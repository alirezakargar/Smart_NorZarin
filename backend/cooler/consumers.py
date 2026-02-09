import json
from datetime import datetime
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from .models import Cooler, Device


class CoolerDataConsumer(AsyncWebsocketConsumer):
    device_id = None
    live_mode = True

    async def connect(self):
        await self.accept()

    async def disconnect(self, close_code):
        if self.device_id is not None:
            await self.channel_layer.group_discard(
                f"cooler_device_{self.device_id}", self.channel_name
            )
        self.device_id = None
        self.live_mode = True

    async def receive(self, text_data=None, bytes_data=None):
        try:
            msg = json.loads(text_data)
            action = msg.get("action")

            if action == "subscribe":
                await self.handle_subscribe(msg)
            elif action == "get_range":
                await self.handle_get_range(msg)
            elif action in ("go_live", "set_live"):
                await self.handle_go_live()
            else:
                await self.send_error(f"Unknown action: {action}")

        except json.JSONDecodeError:
            await self.send_error("Invalid JSON")
        except Exception as e:
            await self.send_error(f"Server error: {str(e)}")

    async def handle_subscribe(self, msg):
        device_id = msg.get("device_id")
        if device_id is None:
            await self.send_error("device_id is required")
            return

        if not await self.device_exists(device_id):
            await self.send_error(f"Device {device_id} not found")
            return

        if self.device_id and self.device_id != int(device_id):
            await self.channel_layer.group_discard(
                f"cooler_device_{self.device_id}", self.channel_name
            )

        self.device_id = int(device_id)
        await self.channel_layer.group_add(
            f"cooler_device_{self.device_id}", self.channel_name
        )

        self.live_mode = True
        await self.send_current_state(initial=True)
        await self.send(text_data=json.dumps({
            "type": "subscribed",
            "device_id": self.device_id,
            "mode": "live",
            "message": f"Now watching device {self.device_id}"
        }))

    async def handle_get_range(self, msg):
        if self.device_id is None:
            await self.send_error("Subscribe to a device first")
            return

        start_str = msg.get("start")
        end_str = msg.get("end")
        if not start_str or not end_str:
            await self.send_error("start and end (ISO) required")
            return

        try:
            start = datetime.fromisoformat(start_str.replace("Z", "+00:00"))
            end = datetime.fromisoformat(end_str.replace("Z", "+00:00"))
        except Exception as e:
            await self.send_error(f"Invalid date format: {e}")
            return

        if start >= end:
            await self.send_error("start must be before end")
            return

        self.live_mode = False

        records = await self.get_range_records(self.device_id, start, end)
        data = [
            {
                "timestamp": r["timestamp"].isoformat(),
                "temp": float(r["temperature"]),
                "hum": float(r["humidity"]),
                "current_1": float(r["current_1"]),
                "current_2": float(r["current_2"]),
            }
            for r in records
        ]

        device_info = await self.get_device_info(self.device_id)

        await self.send(text_data=json.dumps({
            "type": "historical",
            "device_id": self.device_id,
            "device_name": device_info["device_name"],
            "start": start.isoformat(),
            "end": end.isoformat(),
            "data": data,
            "mode": "historical"
        }))

    async def handle_go_live(self):
        if self.device_id is None:
            await self.send_error("No device selected")
            return

        self.live_mode = True
        await self.send_current_state()
        await self.send(text_data=json.dumps({
            "type": "mode_changed",
            "mode": "live",
            "message": "Switched to real-time mode"
        }))

    async def send_current_state(self, initial=False):
        if self.device_id is None:
            return

        records = await self.get_recent_records(self.device_id, limit=180)
        device_info = await self.get_device_info(self.device_id)

        data = [
            {
                "timestamp": r["timestamp"].isoformat(),
                "temp": float(r["temperature"]),
                "hum": float(r["humidity"]),
                "current_1": float(r["current_1"]),
                "current_2": float(r["current_2"]),
            }
            for r in records
        ]

        msg_type = "initial" if initial else "live_update"

        await self.send(text_data=json.dumps({
            "type": msg_type,
            "mode": "live",
            "device_id": self.device_id,
            **device_info,
            "data": data
        }))

    @database_sync_to_async
    def get_recent_records(self, device_id, limit=180):
        return list(
            Cooler.objects
            .filter(device_id=device_id)
            .order_by("-timestamp")[:limit]
            .values("timestamp", "temperature", "humidity", "current_1", "current_2")
        )

    @database_sync_to_async
    def get_range_records(self, device_id, start, end):
        return list(
            Cooler.objects
            .filter(device_id=device_id, timestamp__range=(start, end))
            .order_by("timestamp")
            .values("timestamp", "temperature", "humidity", "current_1", "current_2")
        )

    @database_sync_to_async
    def device_exists(self, device_id):
        return Device.objects.filter(id=device_id).exists()

    @database_sync_to_async
    def get_device_info(self, device_id):
        try:
            dev = Device.objects.get(id=device_id)
            return {
                "device_name": dev.device_name,
                "online": dev.device_status,
                "last_seen": dev.last_seen.isoformat() if dev.last_seen else None,
            }
        except Device.DoesNotExist:
            return {
                "device_name": "Unknown",
                "online": False,
                "last_seen": None,
            }

    async def send_error(self, message):
        await self.send(text_data=json.dumps({
            "type": "error",
            "message": message
        }))

    async def new_cooler_data(self, event):
        if not self.live_mode:
            return
        if self.device_id != event["device_id"]:
            return

        device_info = await self.get_device_info(self.device_id)

        await self.send(text_data=json.dumps({
            "type": "new_data",
            "device_id": event["device_id"],
            **device_info,
            "data": event["data"]
        }))