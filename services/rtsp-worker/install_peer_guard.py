"""Install the peer guard into the pinned MediaMTX source tree."""

from pathlib import Path
import shutil
import sys


def install(root):
    package = root / "internal/staticsources/rtsp"
    path = package / "source.go"
    source = path.read_text(encoding="utf-8")
    anchor = "\tc := &gortsplib.Client{\n"
    if source.count(anchor) != 1:
        raise ValueError("Expected exactly one RTSP static-source client in MediaMTX.")
    setup = """\tif u0.Scheme != "rtsp" || u0.Port() == "" {
\t\treturn fmt.Errorf("RTSP relay requires a pinned explicit RTSP endpoint")
\t}
\tprotocol := gortsplib.ProtocolTCP
"""
    source = source.replace(anchor, setup + anchor)
    old = "\t\tProtocol:           params.Conf.RTSPTransport.Protocol,\n"
    if source.count(old) != 1:
        raise ValueError("MediaMTX RTSP transport configuration changed.")
    source = source.replace(old, """\t\tProtocol:           &protocol,
\t\tDialContext:        pinnedCameraDial(u0.Host),
\t\tListenPacket:       rejectCameraUDP,
""")
    path.write_text(source, encoding="utf-8")
    shutil.copyfile(Path(__file__).with_name("pinned_peer.go"), package / "pinned_peer.go")


if __name__ == "__main__":
    install(Path(sys.argv[1]))
