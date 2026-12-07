<?php
define('WP_USE_THEMES', false);
define('DISABLE_WP_CRON', true);
define('WP_PLUGIN_DIR', '/var/www/html/wp-content/nfp-sprint-20261207/plugins');
define('WP_PLUGIN_URL', 'http://127.0.0.1:8080/wp-content/nfp-sprint-20261207/plugins');
define('WPMU_PLUGIN_DIR', '/var/www/html/wp-content/nfp-sprint-20261207/mu');
require '/var/www/html/wp-load.php';
$url='https://github.com/omhotey/Net-FM-Player-Wordpress/releases/download/v0.3.12/net-fm-player-0.3.12.zip';
add_filter('pre_site_transient_net_fm_player_github_release', static function() use ($url) {return ['tag_name'=>'v0.3.12','draft'=>false,'prerelease'=>false,'assets'=>[['name'=>'net-fm-player-0.3.12.zip','browser_download_url'=>$url,'state'=>'uploaded']]];});
$file='net-fm-player/net-fm-player.php';
$result=apply_filters('update_plugins_github.com',false,['Version'=>'0.3.11'],$file,[]);
$details=apply_filters('plugins_api',false,'plugin_information',(object)['slug'=>'net-fm-player']);
$expected=WP_PLUGIN_URL.'/net-fm-player/assets/netfm-icon.png';
if (($result['icons']['1x'] ?? '')!==$expected || ($details->icons['1x'] ?? '')!==$expected || !is_file(WP_PLUGIN_DIR.'/net-fm-player/assets/netfm-icon.png')) {fwrite(STDERR,"Icon metadata missing\n");exit(1);}
echo "Icon is present in update and plugin information metadata: $expected\n";
