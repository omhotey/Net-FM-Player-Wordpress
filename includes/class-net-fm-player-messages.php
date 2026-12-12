<?php
if (!defined('ABSPATH')) { exit; }

/** Radio announcements are stored on the central WordPress site. */
final class Net_Fm_Player_Messages
{
    private const TYPE = 'nfp_message';
    private const PREFIX = '_nfp_message_';

    private static function safe_url($value) {
        if (strlen(trim((string) $value)) > 2048) return '';
        $url = esc_url_raw(trim((string) $value), ['https']);
        $parts = $url ? wp_parse_url($url) : false;
        return is_array($parts) && ($parts['scheme'] ?? '') === 'https' && !empty($parts['host']) && !isset($parts['user']) && !isset($parts['pass']) ? $url : '';
    }

    private static function image_url($value) {
        if (strlen(trim((string) $value)) > 2048) return '';
        $url = esc_url_raw(trim((string) $value), ['https', 'http']);
        $parts = $url ? wp_parse_url($url) : false;
        if (!is_array($parts) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) return '';
        return ($parts['scheme'] ?? '') === 'https' || (($parts['scheme'] ?? '') === 'http' && in_array($parts['host'], ['localhost', '127.0.0.1'], true)) ? $url : '';
    }

    public static function register() {
        add_action('init', [__CLASS__, 'post_type']);
        add_action('add_meta_boxes', [__CLASS__, 'meta_box']);
        add_action('save_post_' . self::TYPE, [__CLASS__, 'save'], 10, 2);
        add_action('rest_api_init', [__CLASS__, 'route']);
        add_filter('rest_pre_serve_request', [__CLASS__, 'cors'], 20, 4);
        add_filter('manage_nfp_message_posts_columns', [__CLASS__, 'message_columns']);
        add_action('manage_nfp_message_posts_custom_column', [__CLASS__, 'message_column'], 10, 2);
        add_filter('bulk_actions-edit-nfp_message', [__CLASS__, 'pin_bulk_actions']);
        add_filter('handle_bulk_actions-edit-nfp_message', [__CLASS__, 'handle_pin_bulk'], 10, 3);
        add_action('admin_post_nfp_message_pin', [__CLASS__, 'handle_pin_action']);
    }

    public static function message_columns($columns) {
        $result = [];
        foreach ($columns as $key => $label) {
            if ($key === 'date') $result['nfp_pinned'] = 'Закрепление';
            $result[$key] = $label;
        }
        if (!isset($result['nfp_pinned'])) $result['nfp_pinned'] = 'Закрепление';
        return $result;
    }

    public static function message_column($column, $post_id) {
        if ($column !== 'nfp_pinned') return;
        $pinned = get_post_meta($post_id, self::PREFIX . 'pinned', true) === '1';
        echo $pinned ? '<strong>Закреплено</strong>' : 'Не закреплено';
        if (!current_user_can('manage_options')) return;
        $url = wp_nonce_url(admin_url('admin-post.php?action=nfp_message_pin&post=' . (int) $post_id . '&value=' . ($pinned ? '0' : '1')), 'nfp_message_pin_' . $post_id);
        echo '<br><a href="' . esc_url($url) . '" aria-label="' . esc_attr(($pinned ? 'Снять закрепление: ' : 'Закрепить: ') . get_the_title($post_id)) . '">' . esc_html($pinned ? 'Снять закрепление' : 'Закрепить') . '</a>';
    }

    public static function pin_bulk_actions($actions) {
        $actions['nfp_pin'] = 'Закрепить выбранные';
        $actions['nfp_unpin'] = 'Снять закрепление выбранных';
        return $actions;
    }

    public static function handle_pin_bulk($redirect, $action, $post_ids) {
        if (!in_array($action, ['nfp_pin', 'nfp_unpin'], true) || !current_user_can('manage_options')) return $redirect;
        foreach ($post_ids as $id) {
            if (get_post_type($id) === self::TYPE && current_user_can('edit_post', $id)) update_post_meta($id, self::PREFIX . 'pinned', $action === 'nfp_pin' ? '1' : '0');
        }
        return $redirect;
    }

    public static function handle_pin_action() {
        if (!current_user_can('manage_options')) wp_die('Недостаточно прав');
        $id = isset($_GET['post']) ? absint($_GET['post']) : 0;
        if (!$id || get_post_type($id) !== self::TYPE || !current_user_can('edit_post', $id)) wp_die('Сообщение недоступно');
        check_admin_referer('nfp_message_pin_' . $id);
        $value = isset($_GET['value']) && $_GET['value'] === '1' ? '1' : '0';
        update_post_meta($id, self::PREFIX . 'pinned', $value);
        wp_safe_redirect(admin_url('edit.php?post_type=nfp_message'));
        exit;
    }

    public static function post_type() {
        $caps = [];
        foreach (['edit_post','read_post','delete_post','edit_posts','edit_others_posts','publish_posts','read_private_posts','delete_posts','delete_private_posts','delete_published_posts','delete_others_posts','edit_private_posts','edit_published_posts','create_posts'] as $cap) {
            $caps[$cap] = 'manage_options';
        }
        register_post_type(self::TYPE, [
            'labels' => ['name' => 'Сообщения радио', 'singular_name' => 'Сообщение радио', 'add_new_item' => 'Новое сообщение радио', 'edit_item' => 'Изменить сообщение радио'],
            'public' => false, 'show_ui' => true, 'show_in_menu' => 'net-fm-player', 'show_in_rest' => false,
            'supports' => ['title', 'editor', 'excerpt'], 'capabilities' => $caps, 'map_meta_cap' => false,
        ]);
    }

    public static function meta_box() {
        add_meta_box('nfp-message-settings', 'Показ сообщения', [__CLASS__, 'render_box'], self::TYPE, 'normal', 'high');
    }

    public static function render_box($post) {
        wp_nonce_field('nfp_message_save', 'nfp_message_nonce');
        $v = static function ($key) use ($post) { return get_post_meta($post->ID, self::PREFIX . $key, true); };
        $starts = self::date_value((string) $v('starts_at')); $ends = self::date_value((string) $v('ends_at'));
        if ($starts === false || $ends === false || ($starts !== null && $ends !== null && $starts >= $ends)) {
            echo '<div class="notice notice-error inline"><p>Проверьте даты: сообщение не попадает в ленту, если формат неверный или окончание не позже начала.</p></div>';
        }
        echo '<p><strong>Кнопка действия — необязательно</strong><br>Укажите адрес страницы и понятную подпись, например «Открыть сайт».</p>';
        foreach (['link_url'=>'Адрес страницы (HTTPS)', 'link_label'=>'Надпись на кнопке'] as $key => $label) {
            echo '<p><label>' . esc_html($label) . '<br><input class="widefat" name="nfp_message[' . esc_attr($key) . ']" value="' . esc_attr($v($key)) . '"></label></p>';
        }
        $station_options = class_exists('Net_Fm_Player_Plugin') ? Net_Fm_Player_Plugin::get_options()['stations'] ?? [] : [];
        $selected = array_filter(explode(',', (string) $v('stations')));
        echo '<fieldset><legend><strong>Где показывать</strong></legend><p><label><input type="radio" name="nfp_message[station_mode]" value="all" ' . checked(empty($selected), true, false) . '> На всех станциях</label><br><label><input type="radio" name="nfp_message[station_mode]" value="selected" ' . checked(!empty($selected), true, false) . '> Только на выбранных станциях</label></p>';
        foreach ((array) $station_options as $id => $station) {
            echo '<label style="display:block;margin:6px 0"><input type="checkbox" name="nfp_message[station_ids][]" value="' . esc_attr($id) . '" ' . checked(in_array((string) $id, $selected, true), true, false) . '> ' . esc_html($station['station_label'] ?? $id) . '</label>';
        }
        foreach (array_diff($selected, array_map('strval', array_keys((array) $station_options))) as $id) {
            echo '<label style="display:block;margin:6px 0"><input type="checkbox" name="nfp_message[station_ids][]" value="' . esc_attr($id) . '" checked> ' . esc_html('Ранее выбранная станция: ' . $id . ' (нет в настройках)') . '</label>';
        }
        echo '<p class="description">Для отдельных станций отметьте нужные названия. Если ничего не отметить, сообщение не будет показано.</p></fieldset>';
        echo '<fieldset><legend><strong>Когда показывать</strong></legend><p class="description">Время сайта: ' . esc_html(wp_timezone_string()) . '. Начало можно оставить пустым — сообщение появится после публикации; пустое окончание означает без срока.</p>';
        foreach (['starts_at'=>'Начало показа', 'ends_at'=>'Окончание показа'] as $key => $label) {
            $raw = (string) $v($key); $timestamp = self::date_value($raw);
            $local = is_int($timestamp) ? (new DateTimeImmutable('@' . $timestamp))->setTimezone(wp_timezone())->format('Y-m-d\TH:i:s') : '';
            echo '<p><label>' . esc_html($label) . '<br><input type="datetime-local" step="1" name="nfp_message[' . esc_attr($key) . '_local]" value="' . esc_attr($local) . '"></label></p>';
            if ($timestamp === false) echo '<p class="description">Сохранено некорректное значение: ' . esc_html($raw) . '. Выберите дату или снимите публикацию; пока дата не исправлена, сообщение не показывается.</p><input type="hidden" name="nfp_message[' . esc_attr($key) . '_invalid]" value="' . esc_attr($raw) . '">';
        }
        echo '</fieldset>';
        echo '<p><label><input type="checkbox" name="nfp_message[pinned]" value="1" ' . checked($v('pinned'), '1', false) . '> Закрепить</label></p>';
        echo '<p><label><input type="checkbox" name="nfp_message[renotify]" value="1"> Считать изменённое сообщение новым для слушателей</label></p>';
        echo '<p>Текущая версия: ' . esc_html((string) max(1, (int) $v('version'))) . '. Снятие публикации — перевод в черновик; удаление в корзину также исключает сообщение из ленты.</p>';
    }

    public static function save($post_id, $post) {
        if (wp_is_post_revision($post_id) || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) || !current_user_can('manage_options')) { return; }
        if (empty($_POST['nfp_message_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['nfp_message_nonce'])), 'nfp_message_save')) { return; }
        $input = isset($_POST['nfp_message']) && is_array($_POST['nfp_message']) ? wp_unslash($_POST['nfp_message']) : [];
        $version = (int) get_post_meta($post_id, self::PREFIX . 'version', true);
        update_post_meta($post_id, self::PREFIX . 'version', max(1, $version + (!empty($input['renotify']) && $version > 0 ? 1 : 0)));
        foreach (['starts_at','ends_at'] as $key) {
            if (array_key_exists($key . '_local', $input)) {
                $local = trim((string) $input[$key . '_local']);
                if ($local === '') { $value = (string) ($input[$key . '_invalid'] ?? ''); }
                else {
                    $format = strlen($local) === 16 ? '!Y-m-d\TH:i' : '!Y-m-d\TH:i:s';
                    $date = DateTimeImmutable::createFromFormat($format, $local, wp_timezone());
                    $expected = strlen($local) === 16 ? 'Y-m-d\TH:i' : 'Y-m-d\TH:i:s';
                    $value = $date && $date->format($expected) === $local ? $date->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z') : 'invalid-local-date';
                }
            } else { $value = trim((string) ($input[$key] ?? '')); }
            // Invalid dates are retained as invalid and excluded from the public feed.
            update_post_meta($post_id, self::PREFIX . $key, substr(sanitize_text_field($value), 0, 40));
        }
        if (isset($input['station_mode'])) {
            $stations = $input['station_mode'] === 'all' ? [] : array_filter(array_unique(array_map('sanitize_key', (array) ($input['station_ids'] ?? []))));
            if ($input['station_mode'] !== 'all' && !$stations) $stations = ['__none__'];
        } else { $stations = array_filter(array_unique(array_map('sanitize_key', explode(',', (string) ($input['stations'] ?? ''))))); }
        update_post_meta($post_id, self::PREFIX . 'stations', implode(',', array_slice($stations, 0, 50)));
        $url = self::safe_url($input['link_url'] ?? '');
        update_post_meta($post_id, self::PREFIX . 'link_url', $url);
        update_post_meta($post_id, self::PREFIX . 'link_label', wp_html_excerpt(sanitize_text_field($input['link_label'] ?? ''), 80));
        if (array_key_exists('image_url', $input)) update_post_meta($post_id, self::PREFIX . 'image_url', self::image_url($input['image_url']));
        update_post_meta($post_id, self::PREFIX . 'pinned', empty($input['pinned']) ? '0' : '1');
    }

    private static function date_value($value) {
        if ($value === '') { return null; }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s\Z', $value, new DateTimeZone('UTC'));
        return $date && $date->format('Y-m-d\TH:i:s\Z') === $value ? $date->getTimestamp() : false;
    }

    private static function public_station_ids($value) {
        $options = class_exists('Net_Fm_Player_Plugin') ? Net_Fm_Player_Plugin::get_options() : [];
        $stations = is_array($options['stations'] ?? null) ? $options['stations'] : [];
        $ids = [];
        foreach (array_filter(array_map('sanitize_key', explode(',', (string) $value))) as $id) {
            $shortcode = sanitize_key($stations[$id]['station_shortcode'] ?? '');
            $public_id = $shortcode !== '' ? $shortcode : $id;
            if (preg_match('/\A[a-z0-9_-]{1,128}\z/D', $public_id)) $ids[] = $public_id;
        }
        // An invalid selection must never turn into an announcement for all stations.
        if (!$ids && trim((string) $value) !== '') return ['__none__'];
        return array_values(array_unique($ids));
    }

    public static function route() {
        register_rest_route('net-fm-player/v1', '/messages', ['methods' => 'GET', 'callback' => [__CLASS__, 'feed'], 'permission_callback' => '__return_true']);
    }

    public static function cors($served, $result, $request, $server) {
        if ($request->get_route() === '/net-fm-player/v1/messages' && !headers_sent()) {
            header_remove('Access-Control-Allow-Credentials');
            header('Access-Control-Allow-Origin: *');
            header('Cache-Control: no-store, max-age=0');
        }
        return $served;
    }

    public static function feed() {
        $now = time(); $messages = [];
        $posts = get_posts(['post_type' => self::TYPE, 'post_status' => 'publish', 'posts_per_page' => 500, 'orderby' => 'date', 'order' => 'DESC', 'suppress_filters' => true]);
        foreach ($posts as $post) {
            $get = static function ($key) use ($post) { return (string) get_post_meta($post->ID, self::PREFIX . $key, true); };
            $starts = self::date_value($get('starts_at')); $ends = self::date_value($get('ends_at'));
            if ($starts === false || $ends === false || ($starts !== null && $starts > $now) || ($ends !== null && $ends <= $now) || ($starts !== null && $ends !== null && $starts >= $ends)) { continue; }
            $title = wp_html_excerpt(sanitize_text_field($post->post_title), 160);
            if (trim($title) === '') { continue; }
            $url = self::safe_url($get('link_url')); $label = wp_html_excerpt(sanitize_text_field($get('link_label')), 80);
            $messages[] = [
                'id' => (string) $post->ID, 'version' => max(1, (int) $get('version')),
                'title' => $title,
                'summary' => wp_html_excerpt(sanitize_text_field($post->post_excerpt), 300),
                'body' => wp_html_excerpt(sanitize_textarea_field(wp_strip_all_tags($post->post_content)), 5000),
                'body_html' => wp_kses(wp_check_invalid_utf8(substr($post->post_content, 0, 20000), true), ['p'=>[], 'br'=>[], 'strong'=>[], 'b'=>[], 'em'=>[], 'i'=>[], 'ul'=>[], 'ol'=>[], 'li'=>[], 'a'=>['href'=>true], 'img'=>['src'=>true, 'alt'=>true]], ['https', 'http']),
                'link_url' => $url && $label ? $url : '', 'link_label' => $url && $label ? $label : '',
                'image_url' => self::image_url($get('image_url')),
                'pinned' => $get('pinned') === '1', 'starts_at' => $starts === null ? gmdate('Y-m-d\TH:i:s\Z', strtotime($post->post_date_gmt . ' UTC')) : gmdate('Y-m-d\TH:i:s\Z', $starts),
                'ends_at' => $ends === null ? null : gmdate('Y-m-d\TH:i:s\Z', $ends),
                'stations' => self::public_station_ids($get('stations')),
            ];
            if (count($messages) >= 50) { break; }
        }
        return rest_ensure_response(['schema_version' => 1, 'generated_at' => gmdate('Y-m-d\TH:i:s\Z', $now), 'messages' => $messages]);
    }
}
