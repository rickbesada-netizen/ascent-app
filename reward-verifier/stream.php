<?php
// stream.php - plays a video only for a student who unlocked it in Ascent Academy.
// 1) Put your real secret below (Ascent Academy > Reward vault > "Copy website secret").
// 2) Put your video files in the "videos" folder next to this file.
// 3) In the vault, add the video as "On my own website" with the address
//      https://YOUR-DOMAIN/stream.php?file=movie1.mp4
const SECRET        = 'PASTE_SECRET_HERE';
const ALLOWED_EMBED = 'https://selfdevelopmentschool.netlify.app';   // only this site may show the video
const VIDEO_DIR     = __DIR__ . '/videos/';

header('Content-Security-Policy: frame-ancestors ' . ALLOWED_EMBED);
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');
header('Referrer-Policy: no-referrer');

function deny(int $code = 403){ http_response_code($code); exit('Locked'); }

$u = $_GET['u'] ?? ''; $v = $_GET['v'] ?? ''; $exp = $_GET['exp'] ?? ''; $sig = $_GET['sig'] ?? '';
if(!preg_match('/^[0-9a-f-]{36}$/', $u) || !preg_match('/^[0-9a-f-]{36}$/', $v) || !ctype_digit($exp) || !preg_match('/^[0-9a-f]{64}$/', $sig)) deny();
if((int)$exp < time()) deny(410);

// the signed text is the address without our 4 added parts (u, v, exp, sig), without the domain
$k = preg_replace('/[?&]u=[^&]*&v=[^&]*&exp=[^&]*&sig=[^&]*$/', '', $_SERVER['REQUEST_URI']);
if(!hash_equals(hash_hmac('sha256', "$u|$v|$exp|$k", SECRET), $sig)) deny();

$file = basename($_GET['file'] ?? '');
if(!preg_match('/^[\w.\- ]+\.(mp4|webm|mov|m4v)$/i', $file) || !is_file(VIDEO_DIR . $file)){ http_response_code(404); exit; }
$path = VIDEO_DIR . $file;
$mimes = ['mp4'=>'video/mp4','m4v'=>'video/mp4','webm'=>'video/webm','mov'=>'video/quicktime'];
$size = filesize($path); $start = 0; $end = $size - 1;
header('Content-Type: ' . $mimes[strtolower(pathinfo($file, PATHINFO_EXTENSION))]);
header('Accept-Ranges: bytes');
if(isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m)){
  if($m[1] !== '') $start = (int)$m[1];
  if($m[2] !== '') $end = min((int)$m[2], $size - 1);
  if($m[1] === '' && $m[2] !== ''){ $start = max(0, $size - (int)$m[2]); $end = $size - 1; }
  if($start > $end || $start >= $size){ header("Content-Range: bytes */$size"); http_response_code(416); exit; }
  http_response_code(206); header("Content-Range: bytes $start-$end/$size");
}
header('Content-Length: ' . ($end - $start + 1));
$fp = fopen($path, 'rb'); fseek($fp, $start); $left = $end - $start + 1;
while($left > 0 && !feof($fp)){ $chunk = fread($fp, min(65536, $left)); echo $chunk; $left -= strlen($chunk); flush(); }
fclose($fp);
