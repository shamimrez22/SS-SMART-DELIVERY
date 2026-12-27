<?php
/**
 * Zero-config entry point for cPanel, Hostinger, Namecheap, Apache, LiteSpeed, or any PHP hosting.
 * Extract the GitHub ZIP directly into public_html/ (or any subfolder/addon domain) and it runs immediately
 * without running npm install or npm run build.
 */

$app_dir = __DIR__ . '/app/';
$index_file = $app_dir . 'index.html';

if (!is_file($index_file)) {
    http_response_code(503);
    header('Content-Type: text/plain; charset=UTF-8');
    echo 'Pre-built app/index.html not found. Run "npm run build:wp" or push to GitHub so GitHub Actions builds it automatically.';
    exit;
}

$html = file_get_contents($index_file);
if ($html === false) {
    http_response_code(500);
    header('Content-Type: text/plain; charset=UTF-8');
    echo 'Unable to load storefront.';
    exit;
}

$script_dir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
$base_path = rtrim($script_dir, '/') . '/app/';
$base_path = preg_replace('#/+#', '/', $base_path);

$base_tag = '<base href="' . htmlspecialchars($base_path, ENT_QUOTES, 'UTF-8') . '" />';
$html = preg_replace('/<head([^>]*)>/i', "<head$1>\n    " . $base_tag, $html, 1);
$html = str_replace('/src/assets/', htmlspecialchars($base_path, ENT_QUOTES, 'UTF-8') . 'src/assets/', $html);

header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');
echo $html;
