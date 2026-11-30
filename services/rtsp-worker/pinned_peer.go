// This file is compiled into MediaMTX's RTSP static-source package.
package rtsp

import (
	"context"
	"errors"
	"net"
	"net/netip"
)

func pinnedCameraDial(peer string) func(context.Context, string, string) (net.Conn, error) {
	expected, parseErr := netip.ParseAddrPort(peer)
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		actual, err := netip.ParseAddrPort(address)
		if parseErr != nil || err != nil || network != "tcp" || actual != expected ||
			expected.Port() == 0 || expected.Addr().Zone() != "" {
			return nil, errors.New("RTSP destination differs from the verified camera endpoint")
		}
		return (&net.Dialer{}).DialContext(ctx, "tcp", expected.String())
	}
}

func rejectCameraUDP(string, string) (net.PacketConn, error) {
	return nil, errors.New("RTSP relay requires interleaved TCP")
}
