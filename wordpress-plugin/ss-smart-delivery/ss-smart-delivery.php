<?php
/**
 * Plugin Name: SS SMART DELIVERY Storefront
 * Plugin URI:  https://github.com/
 * Description: Embeds the SS SMART DELIVERY e-commerce storefront, product catalog, and standalone cash-on-delivery landing pages inside WordPress via the [ss_smart_delivery] shortcode.
 * Version:     1.0.0
 * Author:      SS SMART DELIVERY
 * License:     GPL-2.0+
 * Text Domain: ss-smart-delivery
 */

if (!defined('ABSPATH')) {
    exit;
}

define('SS_SD_VERSION', '1.0.0');
define('SS_SD_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('SS_SD_PLUGIN_URL', plugin_dir_url(__FILE__));

/**
 * Enqueue built Vite CSS/JS assets when the shortcode is present.
 */
function ss_sd_enqueue_assets() {
    $assets_dir = SS_SD_PLUGIN_DIR . 'app/assets';
    $assets_url = SS_SD_PLUGIN_URL . 'app/assets';

    if (is_dir($assets_dir)) {
        $files = scandir($assets_dir);
        if (is_array($files)) {
            foreach ($files as $file) {
                if (substr($file, -4) === '.css') {
                    wp_enqueue_style(
                        'ss-sd-style-' . md5($file),
                        $assets_url . '/' . $file,
                        array(),
                        SS_SD_VERSION
                    );
                } elseif (substr($file, -3) === '.js') {
                    wp_enqueue_script(
                        'ss-sd-script-' . md5($file),
                        $assets_url . '/' . $file,
                        array(),
                        SS_SD_VERSION,
                        true
                    );
                    add_filter('script_loader_tag', function ($tag, $handle) use ($file) {
                        if ($handle === 'ss-sd-script-' . md5($file)) {
                            return str_replace('<script ', '<script type="module" ', $tag);
                        }
                        return $tag;
                    }, 10, 2);
                }
            }
        }
    }

    wp_enqueue_style(
        'ss-sd-fonts',
        'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
        array(),
        null
    );
}

/**
 * Register shortcode [ss_smart_delivery]
 * Supports optional attribute: [ss_smart_delivery url="https://your-hosted-backend.com"]
 */
function ss_sd_render_shortcode($atts) {
    $atts = shortcode_atts(array(
        'url'    => get_option('ss_sd_app_url', ''),
        'height' => '100vh',
    ), $atts, 'ss_smart_delivery');

    $app_url = esc_url(trim($atts['url']));
    $height  = esc_attr(trim($atts['height']));

    // If a live hosted Node/Express URL is configured, embed seamlessly for full backend API sync
    if (!empty($app_url)) {
        $lp_slug = isset($_GET['lp']) ? sanitize_text_field(wp_unslash($_GET['lp'])) : '';
        $prod_sku = isset($_GET['product']) ? sanitize_text_field(wp_unslash($_GET['product'])) : '';
        $params = array();
        if (!empty($lp_slug)) {
            $params['lp'] = $lp_slug;
        }
        if (!empty($prod_sku)) {
            $params['product'] = $prod_sku;
        }
        $src = !empty($params) ? add_query_arg($params, $app_url) : $app_url;

        return sprintf(
            '<iframe src="%s" style="width:100%%;min-height:%s;border:0;display:block;" loading="lazy" allow="clipboard-write"></iframe>',
            esc_url($src),
            $height
        );
    }

    // Otherwise mount the bundled React storefront directly inside WordPress
    ss_sd_enqueue_assets();
    return '<div id="root" class="ss-smart-delivery-mount" style="width:100%;max-width:100%;min-height:100vh;"></div>';
}
add_shortcode('ss_smart_delivery', 'ss_sd_render_shortcode');

/**
 * WordPress Admin Settings Page for White-Label Storefront
 */
function ss_sd_register_admin_menu() {
    add_menu_page(
        'Storefront Plugin',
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
}
add_action('admin_init', 'ss_sd_register_settings');

function ss_sd_settings_page_html() {
    if (!current_user_can('manage_options')) {
        return;
    }
    ?>
    <div class="wrap">
        <h1>White-Label E-Commerce Storefront — Settings</h1>
        <p>Add the shortcode <code>[ss_smart_delivery]</code> to any WordPress Page to display your full storefront or campaign landing page.</p>
        <p><strong>Change Website Name, Logo &amp; Favicon:</strong> Open your storefront Admin Panel (click the brand logo or press <code>Ctrl + Shift + A</code>) &rarr; <strong>Setting &amp; Verify &rarr; STORE IDENTITY &amp; CONTACT</strong>. All changes apply automatically across the header, footer, landing pages, invoices, browser tab, and WhatsApp greetings.</p>
        <form method="post" action="options.php">
            <?php settings_fields('ss_sd_options'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="ss_sd_app_url">Live Backend App URL (Optional)</label></th>
                    <td>
                        <input name="ss_sd_app_url" id="ss_sd_app_url" type="url" class="regular-text" value="<?php echo esc_attr(get_option('ss_sd_app_url', '')); ?>" placeholder="https://your-store.example.com" />
                        <p class="description">Recommended for full server-side order sync &amp; admin login. Leave blank to load the bundled frontend build inside <code>/app</code>.</p>
                    </td>
                </tr>
            </table>
            <?php submit_button('Save Settings'); ?>
        </form>
        <hr />
        <h2>Quick Usage</h2>
        <ul style="list-style:disc;padding-left:20px;">
            <li>Full Storefront: <code>[ss_smart_delivery]</code></li>
            <li>Custom Hosted URL: <code>[ss_smart_delivery url="https://your-app.com"]</code></li>
            <li>Landing Page Link Format: <code>https://yoursite.com/your-page/?lp=your-slug</code></li>
        </ul>
    </div>
    <?php
}
