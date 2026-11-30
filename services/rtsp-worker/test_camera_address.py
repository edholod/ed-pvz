import socket
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, patch

from camera_address import CameraAddressError, parse_camera_address, resolve_public_peer


class ParseCameraAddressTest(TestCase):
    def test_public_camera_with_escaped_credentials(self):
        url = "rtsp://reader:p%40ss@camera.example.com:8554/live?stream=1"
        camera = parse_camera_address(url)
        self.assertEqual((camera.host, camera.port, camera.request_uri), ("camera.example.com", 8554, url))
        self.assertNotIn("p%40ss", repr(camera))

    def test_unsafe_and_malformed_endpoints(self):
        for value in [
            "http://example.com/live", "rtsp://localhost/live", "rtsp://127.0.0.1/live",
            "rtsp://169.254.169.254/live", "rtsp://192.168.1.10/live",
            "rtsp://224.0.0.1/live", "rtsp://[::ffff:127.0.0.1]/live",
            "rtsp://example.com:0/live", "rtsp://example.com/live#fragment",
            "rtsp://reader:bad%zz@example.com/live",
        ]:
            with self.subTest(value=value), self.assertRaises(CameraAddressError):
                parse_camera_address(value)


class ResolveCameraAddressTest(IsolatedAsyncioTestCase):
    async def test_resolver_returns_numeric_peer(self):
        camera = parse_camera_address("rtsp://camera.example.com/live")
        with patch("asyncio.get_running_loop") as loop:
            loop.return_value.getaddrinfo = AsyncMock(return_value=[
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.215.14", 554)),
            ])
            self.assertEqual(await resolve_public_peer(camera), ("93.184.215.14", 554))

    async def test_rejects_dns_with_mixed_public_and_private_answers(self):
        camera = parse_camera_address("rtsp://camera.example.com/live")
        with patch("asyncio.get_running_loop") as loop:
            loop.return_value.getaddrinfo = AsyncMock(return_value=[
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.215.14", 554)),
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.15", 554)),
            ])
            with self.assertRaises(CameraAddressError):
                await resolve_public_peer(camera)
