<?php
/**
 * Plugin Name: SS SMART DELIVERY Storefront
 * Plugin URI:  https://github.com/
 * Description: Zero-config WordPress plugin for the SS SMART DELIVERY e-commerce storefront, product catalog, and standalone Cash-on-Delivery landing pages. Upload the GitHub ZIP directly and activate — no build step required.
 * Version:     1.1.0
 * Author:      SS SMART DELIVERY
 * License:     GPL-2.0+
 * Text Domain: ss-smart-delivery
 */

if (!defined('ABSPATH')) {
    exit;
}

if (!defined('SS_SD_VERSION')) {
    define('SS_SD_VERSION', '1.1.0');
}
if (!defined('SS_SD_PLUGIN_DIR')) {
    define('SS_SD_PLUGIN_DIR', plugin_dir_path(__FILE__));
}
if (!defined('SS_SD_PLUGIN_URL')) {
    define('SS_SD_PLUGIN_URL', plugin_dir_url(__FILE__));
}

/**
 * Locate the pre-built Vite storefront directory (supports both raw GitHub ZIP
 * layout and standalone plugin ZIP layout without any manual configuration).
 */
function ss_sd_resolve_app_location() {
    $candidates = array(
        array(
            'dir' => SS_SD_PLUGIN_DIR . 'app/',
            'url' => SS_SD_PLUGIN_URL . 'app/',
        ),
        array(
            'dir' => SS_SD_PLUGIN_DIR . 'wordpress-plugin/ss-smart-delivery/app/',
            'url' => SS_SD_PLUGIN_URL . 'wordpress-plugin/ss-smart-delivery/app/',
        ),
    );

    foreach ($candidates as $candidate) {
        if (is_file($candidate['dir'] . 'index.html')) {
            return $candidate;
        }
    }

    return $candidates[0];
}

/**
 * Parse built app/index.html so only entry scripts, modulepreloads, and stylesheets
 * are loaded (never eagerly executing lazy-split chunks).
 */
function ss_sd_parse_entry_assets($app_dir) {
    $index_file = $app_dir . 'index.html';
    $assets = array(
        'styles'   => array(),
        'preloads' => array(),
        'scripts'  => array(),
    );

    if (!is_file($index_file)) {
        return $assets;
    }

    $html = @file_get_contents($index_file);
    if (!is_string($html) || $html === '') {
        return $assets;
    }

    if (preg_match_all('/<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\'][^>]*>/i', $html, $matches)) {
        foreach ($matches[1] as $href) {
            if (strpos($href, 'http://') === 0 || strpos($href, 'https://') === 0) {
                continue;
            }
            $assets['styles'][] = ltrim(preg_replace('/^\.\//', '', $href), '/');
        }
    }

    if (preg_match_all('/<link\b[^>]*rel=["\']modulepreload["\'][^>]*href=["\']([^"\']+)["\'][^>]*>/i', $html, $matches)) {
        foreach ($matches[1] as $href) {
            if (strpos($href, 'http://') === 0 || strpos($href, 'https://') === 0) {
                continue;
            }
            $assets['preloads'][] = ltrim(preg_replace('/^\.\//', '', $href), '/');
        }
    }

    if (preg_match_all('/<script\b[^>]*type=["\']module["\'][^>]*src=["\']([^"\']+)["\'][^>]*>/i', $html, $matches)) {
        foreach ($matches[1] as $src) {
            if (strpos($src, 'http://') === 0 || strpos($src, 'https://') === 0) {
                continue;
            }
            $assets['scripts'][] = ltrim(preg_replace('/^\.\//', '', $src), '/');
        }
    }

    return $assets;
}

/**
 * Resolve module/preload handles once so script_loader_tag adds type="module".
 */
function ss_sd_enqueue_assets() {
    $loc = ss_sd_resolve_app_location();
    $assets = ss_sd_parse_entry_assets($loc['dir']);
    $app_url = $loc['url'];

    // Fallback: if index.html couldn't be parsed, scan top-level entry CSS/JS
    if (empty($assets['scripts']) && is_dir($loc['dir'] . 'assets')) {
        $files = scandir($loc['dir'] . 'assets');
        if (is_array($files)) {
            foreach ($files as $file) {
                if (substr($file, -4) === '.css') {
                    $assets['styles'][] = 'assets/' . $file;
                } elseif (preg_match('/^index-.*\.js$/', $file)) {
                    $assets['scripts'][] = 'assets/' . $file;
                }
            }
        }
    }

    foreach ($assets['styles'] as $rel) {
        wp_enqueue_style(
            'ss-sd-style-' . md5($rel),
            $app_url . $rel,
            array(),
            SS_SD_VERSION
        );
    }

    $module_handles = array();
    foreach ($assets['scripts'] as $rel) {
        $handle = 'ss-sd-script-' . md5($rel);
        $module_handles[] = $handle;
        wp_enqueue_script(
            $handle,
            $app_url . $rel,
            array(),
            SS_SD_VERSION,
            true
        );
    }

    if (!empty($module_handles)) {
        add_filter('script_loader_tag', function ($tag, $handle) use ($module_handles) {
            if (in_array($handle, $module_handles, true) && strpos($tag, 'type="module"') === false) {
                return str_replace('<script ', '<script type="module" crossorigin ', $tag);
            }
            return $tag;
        }, 10, 2);
    }

    if (!empty($assets['preloads'])) {
        add_action('wp_head', function () use ($assets, $app_url) {
            foreach ($assets['preloads'] as $rel) {
                echo '<link rel="modulepreload" crossorigin href="' . esc_url($app_url . $rel) . '" />' . "\n";
            }
        }, 2);
    }

    wp_enqueue_style(
        'ss-sd-fonts',
        'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
        array(),
        null
    );
}

/**
 * Render the standalone HTML app directly for full-screen storefront pages
 * (bypasses theme header/footer CSS conflicts for pixel-perfect speed & look).
 */
function ss_sd_render_standalone_app() {
    $loc = ss_sd_resolve_app_location();
    $index_file = $loc['dir'] . 'index.html';
    if (!is_file($index_file)) {
        return false;
    }

    $html = @file_get_contents($index_file);
    if (!is_string($html) || $html === '') {
        return false;
    }

    $base_tag = '<base href="' . esc_url($loc['url']) . '" />';
    $html = preg_replace('/<head([^>]*)>/i', "<head$1>\n    " . $base_tag, $html, 1);
    $html = str_replace('/src/assets/', esc_url($loc['url']) . 'src/assets/', $html);

    status_header(200);
    header('Content-Type: text/html; charset=UTF-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    echo $html;
    exit;
}

/**
 * Auto-create a "Shop" page with [ss_smart_delivery] on activation so users
 * don't have to configure anything manually after uploading the ZIP.
 */
function ss_sd_activate() {
    if (get_option('ss_sd_fullscreen_mode', false) === false) {
        add_option('ss_sd_fullscreen_mode', '1');
    }

    $existing_page_id = (int) get_option('ss_sd_shop_page_id', 0);
    if ($existing_page_id > 0 && get_post_status($existing_page_id) === 'publish') {
        return;
    }

    $page = get_page_by_path('shop-store');
    if ($page && isset($page->ID)) {
        update_option('ss_sd_shop_page_id', (int) $page->ID);
        return;
    }

    $page_id = wp_insert_post(array(
        'post_title'   => 'Shop Store',
        'post_name'    => 'shop-store',
        'post_content' => '[ss_smart_delivery]',
        'post_status'  => 'publish',
        'post_type'    => 'page',
    ));

    if (!is_wp_error($page_id) && $page_id > 0) {
        update_option('ss_sd_shop_page_id', (int) $page_id);
    }
}
register_activation_hook(__FILE__, 'ss_sd_activate');

/**
 * Serve the storefront cleanly fullscreen when viewing a [ss_smart_delivery] page
 * (if fullscreen mode is enabled OR if a standalone ?lp=... campaign link is opened).
 */
function ss_sd_maybe_serve_fullscreen() {
    if (is_admin() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST)) {
        return;
    }

    $is_campaign_link = isset($_GET['lp']) || isset($_GET['product']);
    $fullscreen_enabled = get_option('ss_sd_fullscreen_mode', '1') === '1';
    $home_override = get_option('ss_sd_home_override', '0') === '1';
    $custom_url = trim((string) get_option('ss_sd_app_url', ''));

    // Let shortcode handle custom iframe backend URL mode
    if ($custom_url !== '') {
        return;
    }

    if ($home_override && (is_front_page() || is_home())) {
        ss_sd_render_standalone_app();
    }

    if (is_singular()) {
        $post = get_queried_object();
        if ($post && isset($post->post_content) && has_shortcode($post->post_content, 'ss_smart_delivery')) {
            if ($fullscreen_enabled || $is_campaign_link) {
                ss_sd_render_standalone_app();
            }
        }
    }
}
add_action('template_redirect', 'ss_sd_maybe_serve_fullscreen', 1);

/**
 * Register shortcode [ss_smart_delivery]
 * Optional attributes: [ss_smart_delivery url="https://your-hosted-backend.com" height="100vh"]
 */
function ss_sd_render_shortcode($atts) {
    $atts = shortcode_atts(array(
        'url'    => get_option('ss_sd_app_url', ''),
        'height' => '100vh',
    ), $atts, 'ss_smart_delivery');

    $app_url = esc_url(trim($atts['url']));
    $height  = esc_attr(trim($atts['height']));

    if (!empty($app_url)) {
        $params = array();
        if (isset($_GET['lp'])) {
            $params['lp'] = sanitize_text_field(wp_unslash($_GET['lp']));
        }
        if (isset($_GET['product'])) {
            $params['product'] = sanitize_text_field(wp_unslash($_GET['product']));
        }
        $src = !empty($params) ? add_query_arg($params, $app_url) : $app_url;

        return sprintf(
            '<iframe src="%s" style="width:100%%;min-height:%s;border:0;display:block;" loading="eager" allow="clipboard-write"></iframe>',
            esc_url($src),
            $height
        );
    }

    ss_sd_enqueue_assets();
    return '<div id="root" class="ss-smart-delivery-mount" style="width:100%;max-width:100%;min-height:100vh;"></div>';
}
add_shortcode('ss_smart_delivery', 'ss_sd_render_shortcode');

/**
 * WordPress Admin Settings Page
 */
function ss_sd_register_admin_menu() {
    add_menu_page(
        'SS Smart Delivery',
        'Storefront',
        'manage_options',
        'ss-smart-delivery',
        'ss_sd_settings_page_html',
        'dashicons-store',
        56
    );
}
add_action('admin_menu', 'ss_sd_register_admin_menu');

function ss_sd_register_settings() {
    register_setting('ss_sd_options', 'ss_sd_app_url', array(
        'type'              => 'string',
        'sanitize_callback' => 'esc_url_raw',
        'default'           => '',
    ));
    register_setting('ss_sd_options', 'ss_sd_fullscreen_mode', array(
        'type'              => 'string',
        'sanitize_callback' => function ($v) { return $v === '1' ? '1' : '0'; },
        'default'           => '1',
    ));
    register_setting('ss_sd_options', 'ss_sd_home_override', array(
        'type'              => 'string',
        'sanitize_callback' => function ($v) { return $v === '1' ? '1' : '0'; },
        'default'           => '0',
    ));
}
add_action('admin_init', 'ss_sd_register_settings');

function ss_sd_settings_page_html() {
    if (!current_user_can('manage_options')) {
        return;
    }
    $shop_page_id = (int) get_option('ss_sd_shop_page_id', 0);
    $shop_url = $shop_page_id > 0 ? get_permalink($shop_page_id) : home_url('/shop-store/');
    ?>
    <div class="wrap">
        <h1>SS SMART DELIVERY — Storefront Settings</h1>
        <p>Your storefront is ready! View your auto-created page here: <a href="<?php echo esc_url($shop_url); ?>" target="_blank" rel="noopener"><strong><?php echo esc_html($shop_url); ?></strong></a></p>
        <p>Or paste <code>[ss_smart_delivery]</code> into any WordPress page.</p>
        <form method="post" action="options.php">
            <?php settings_fields('ss_sd_options'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row">Show Storefront on Homepage</th>
                    <td>
                        <label>
                            <input type="checkbox" name="ss_sd_home_override" value="1" <?php checked(get_option('ss_sd_home_override', '0'), '1'); ?> />
                            Display the SS SMART DELIVERY storefront directly on your main domain homepage (<code><?php echo esc_html(home_url('/')); ?></code>)
                        </label>
                    </td>
                </tr>
                <tr>
                    <th scope="row">Fullscreen Standalone Mode</th>
                    <td>
                        <label>
                            <input type="checkbox" name="ss_sd_fullscreen_mode" value="1" <?php checked(get_option('ss_sd_fullscreen_mode', '1'), '1'); ?> />
                            Render cleanly without WordPress theme header/footer conflicts (Recommended)
                        </label>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="ss_sd_app_url">Live Backend App URL (Optional)</label></th>
                    <td>
                        <input name="ss_sd_app_url" id="ss_sd_app_url" type="url" class="regular-text" value="<?php echo esc_attr(get_option('ss_sd_app_url', '')); ?>" placeholder="https://your-store.example.com" />
                        <p class="description">Leave blank to run the built-in storefront bundle directly from this plugin (connected to Firebase automatically).</p>
                    </td>
                </tr>
            </table>
            <?php submit_button('Save Settings'); ?>
        </form>
        <hr />
        <h2>Quick Links</h2>
        <ul style="list-style:disc;padding-left:20px;">
            <li>Storefront Shortcode: <code>[ss_smart_delivery]</code></li>
            <li>Campaign Landing Page Link: <code><?php echo esc_html(add_query_arg('lp', 'your-slug', $shop_url)); ?></code></li>
            <li>Product Direct Link: <code><?php echo esc_html(add_query_arg('product', 'SKU', $shop_url)); ?></code></li>
        </ul>
    </div>
    <?php
}
