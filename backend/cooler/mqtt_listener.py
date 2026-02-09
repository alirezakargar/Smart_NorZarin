import json
import logging
from typing import Any
import paho.mqtt.client as mqtt
import os
from django.utils import timezone
from .models import Cooler, Device
from channels.layers import get_channel_layer
from asgiref.sync import async_to_sync

logger = logging.getLogger(__name__)

MQTT_BROKER = os.getenv("MQTT_BROKER")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_USERNAME = os.getenv("MQTT_USERNAME")
MQTT_PASSWORD = os.getenv("MQTT_PASSWORD")
MQTT_TOPIC = os.getenv("MQTT_TOPIC", "cooler/data")
CLIENT_ID = "django-cooler-listener-v3"


def on_connect(client: mqtt.Client, userdata: Any, flags: dict, rc: int, properties=None):
    if rc == 0:
        logger.info("MQTT connected → subscribing to %s (QoS 1)", MQTT_TOPIC)
        client.subscribe(MQTT_TOPIC, qos=1)
    else:
        logger.error("MQTT connection failed → rc = %s", rc)


def on_message(client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage):
    try:
        payload_str = msg.payload.decode("utf-8")
        logger.debug("Received: %s → %s", msg.topic, payload_str)
        data = json.loads(payload_str)

        device_name = data.get("device_name")
        if not device_name:
            logger.error("Missing 'device_name' in payload → discarded")
            return

        # Get or create device
        device, created = Device.objects.get_or_create(
            device_name=device_name,
            defaults={"device_status": True}
        )
        if created:
            logger.info("Created new device: %s (id=%d)", device_name, device.id)

        # Parse values
        temperature = float(data["temp"])
        humidity    = float(data["hum"])
        current_1   = float(data["current_1"])
        current_2   = float(data["current_2"])

        # Timestamp: device-provided or server time
        ts_str = data.get("timestamp")
        timestamp = timezone.now()
        if ts_str:
            try:
                from dateutil import parser
                timestamp = parser.isoparse(ts_str)
            except Exception:
                logger.warning("Invalid timestamp → using server time")

        # Save reading
        record = Cooler.objects.create(
            device=device,
            temperature=temperature,
            humidity=humidity,
            current_1=current_1,
            current_2=current_2,
            timestamp=timestamp,
        )

        # Update device last_seen & status
        device.last_seen = timestamp
        device.device_status = True
        device.save(update_fields=["last_seen", "device_status"])

        logger.info(
            "Saved → %s | %.1f°C | %.1f%% | %s",
            device.device_name, temperature, humidity, timestamp
        )

        # Broadcast to WebSocket group
        channel_layer = get_channel_layer()
        if channel_layer:
            group_name = f"cooler_device_{device.id}"
            async_to_sync(channel_layer.group_send)(
                group_name,
                {
                    "type": "new_cooler_data",
                    "device_id": device.id,
                    "data": {
                        "temp": float(temperature),
                        "hum": float(humidity),
                        "current_1": float(current_1),
                        "current_2": float(current_2),
                        "timestamp": record.timestamp.isoformat(),
                    }
                }
            )
            logger.debug("Broadcast sent to %s", group_name)

    except json.JSONDecodeError as e:
        logger.error("Invalid JSON: %s | raw: %r", e, msg.payload)
    except (KeyError, ValueError) as e:
        logger.error("Missing/invalid field: %s | payload: %s", e, payload_str)
    except Exception:
        logger.exception("Unexpected error in MQTT handler")


def start_mqtt_listener():
    if not MQTT_BROKER:
        logger.error("MQTT_BROKER not set → cannot start")
        return

    client = mqtt.Client(
        client_id=CLIENT_ID,
        protocol=mqtt.MQTTv5,
        callback_api_version=mqtt.CallbackAPIVersion.VERSION2
    )
    client.on_connect = on_connect
    client.on_message = on_message

    if MQTT_USERNAME and MQTT_PASSWORD:
        client.username_pw_set(MQTT_USERNAME, MQTT_PASSWORD)

    logger.info("Connecting to %s:%d ...", MQTT_BROKER, MQTT_PORT)
    try:
        client.connect(MQTT_BROKER, MQTT_PORT, keepalive=60)
        client.loop_forever()
    except Exception as e:
        logger.exception("MQTT listener crashed: %s", e)