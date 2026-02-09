from django.apps import AppConfig
import sys
import threading

class CoolerConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'cooler'
    
    def ready(self):
            # Only start in development server (avoid running twice in production / gunicorn / etc.)
            if 'runserver' in sys.argv:
                try:
                    from .mqtt_listener import start_mqtt_listener
                    thread = threading.Thread(
                        target=start_mqtt_listener,
                        name="MQTT-Cooler-Listener",
                        daemon=True
                    )
                    thread.start()
                    print("→ MQTT background listener thread started")
                except Exception as e:
                    print("!!! Failed to start MQTT listener thread !!!")
                    print(e)