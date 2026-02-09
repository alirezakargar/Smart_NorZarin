"""
ASGI config for core project.
It exposes the ASGI callable as a module-level variable named ``application``.
"""

import os

from django.core.asgi import get_asgi_application
from channels.routing import ProtocolTypeRouter, URLRouter

# Import your app's websocket routes
# Replace 'yourapp' with the real name of the app that has routing.py
# (the folder that contains models.py, consumers.py, routing.py)
from cooler.routing import websocket_urlpatterns

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')

application = ProtocolTypeRouter({
    # HTTP → normal Django views / REST / admin / etc.
    "http": get_asgi_application(),

    # WebSocket → your Cooler consumer
    "websocket": URLRouter(websocket_urlpatterns),
})