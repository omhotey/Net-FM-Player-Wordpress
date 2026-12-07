<?php
// This anonymous, browser-private marker changes when the cached script is fetched again.
header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: private, max-age=31536000, immutable');
header('X-Content-Type-Options: nosniff');
echo 'window.netFmCacheMarker=' . json_encode(bin2hex(random_bytes(16))) . ';';
