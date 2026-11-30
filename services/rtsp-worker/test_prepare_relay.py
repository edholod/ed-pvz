from unittest import TestCase

from camera_address import parse_camera_address
from prepare_relay import hls_config, relay_config


class RelayConfigTest(TestCase):
    def test_unconfigured_render_service_has_no_streams_or_users(self):
        config = hls_config(10000)
        self.assertEqual(config["hlsAddress"], ":10000")
        self.assertEqual(config["paths"], {})
        self.assertEqual(config["authInternalUsers"], [])


    def test_hls_only_with_named_read_only_identity_and_pinned_source(self):
        camera = parse_camera_address("rtsp://view:p%40ss@camera.example.com:8554/live?stream=1")
        config = relay_config(camera, ("93.184.215.14", 8554), "reader", "example-test-password-only")
        path = config["paths"]["camera"]
        self.assertEqual(path["source"], "rtsp://view:p%40ss@93.184.215.14:8554/live?stream=1")
        self.assertEqual(path["rtspTransport"], "tcp")
        self.assertTrue(path["sourceOnDemand"])
        self.assertEqual(config["authInternalUsers"][0]["permissions"], [{"action": "read", "path": "camera"}])
        self.assertTrue(config["hls"])
        for key in ["rtsp", "rtmp", "webrtc", "srt", "api", "playback"]:
            self.assertFalse(config[key])

    def test_ipv6_uses_brackets(self):
        camera = parse_camera_address("rtsp://camera.example.com/live")
        config = relay_config(camera, ("2606:4700:4700::1111", 554), "viewer", "example-test-password-only")
        self.assertEqual(config["paths"]["camera"]["source"], "rtsp://[2606:4700:4700::1111]:554/live")

    def test_synthetic_source_and_publisher_are_loopback_only(self):
        from start_render import demo_configs

        origin, relay = demo_configs(10000)
        self.assertEqual(origin["rtspAddress"], "127.0.0.1:18554")
        self.assertFalse(origin["hls"])
        self.assertEqual(origin["authInternalUsers"][0]["ips"], ["127.0.0.1"])
        self.assertFalse(relay["rtsp"])
        self.assertEqual(relay["paths"]["camera"]["source"], "rtsp://127.0.0.1:18554/pattern")
        self.assertEqual(relay["authInternalUsers"][0]["permissions"], [{"action": "read", "path": "camera"}])
