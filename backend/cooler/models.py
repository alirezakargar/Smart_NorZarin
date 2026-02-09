from django.db import models
from django.utils import timezone


class Device(models.Model):
    device_name = models.CharField(
        max_length=100,
        unique=True,
        verbose_name="Device name"
    )
    device_status = models.BooleanField(
        default=True,
        verbose_name="Status (online)"
    )
    last_seen = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Last seen"
    )

    class Meta:
        verbose_name = "Device"
        verbose_name_plural = "Devices"

    def __str__(self):
        return self.device_name


class Cooler(models.Model):
    device = models.ForeignKey(
        Device,
        on_delete=models.CASCADE,
        related_name="readings"
    )
    temperature = models.FloatField(verbose_name="Temperature (°C)")
    humidity    = models.FloatField(verbose_name="Humidity (%)")
    current_1   = models.FloatField(verbose_name="Current 1 (A)")
    current_2   = models.FloatField(verbose_name="Current 2 (A)")
    timestamp   = models.DateTimeField(
        default=timezone.now,
        db_index=True,
        verbose_name="Timestamp"
    )

    class Meta:
        ordering = ["-timestamp"]
        verbose_name_plural = "Cooler readings"

    def __str__(self):
        return f"{self.timestamp:%Y-%m-%d %H:%M} | {self.temperature:.1f}°C | {self.device.device_name}"