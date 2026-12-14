#!/bin/sh
source ~/.bash_profile
rm ./www/js/*~ 2>/dev/null
rm ./www/js/DEADJOE 2>/dev/null
rm ./www/locale/*~ 2>/dev/null
rm ./www/*~ 2>/dev/null

./scripts/appGMK.sh

# Temporary replacement of App Version from config.xml
APP_VERSION=$(node -p "require('fs').readFileSync('config.xml', 'utf8').match(/version=\"([^\"]+)\"/)[1]")
sed -i -E "s/appVersion: '[^']*'/appVersion: '$APP_VERSION'/g" www/js/main.js

grunt makeFW

# Stamp sw.js with build timestamp to bust Service Worker cache
BUILD_TS=$(date +%Y%m%d%H%M%S)
# Self-heal: normalize any frozen timestamp back to the placeholder first, so an
# interrupted previous build can't permanently freeze the cache name.
sed -i -E "s/OpenSprinkler-v[0-9]{14}/OpenSprinkler-v__BUILD_TIMESTAMP__/g" www/sw.js
sed -i "s/__BUILD_TIMESTAMP__/$BUILD_TS/g" www/sw.js

# Stamp the stylesheet links in index.html with the build timestamp, so a phone or
# browser never combines new scripts with a cached old main.css/analog.css. Same
# self-heal as for sw.js: an interrupted build leaves a 14 digit stamp behind.
sed -i -E "s/(css\/(main|analog)\.css)\?v=[0-9]{14}/\1?v=__CSS_BUILD__/g" www/index.html
sed -i "s/__CSS_BUILD__/$BUILD_TS/g" www/index.html

#cd www/js
#cat jquery.js libs.js main.js analog.js apexcharts.min.js >app.js
#cd ..
#cd ..

cordova build browser --release
cp www/modules.json platforms/browser/www
chown stefan:www platforms/* -R
./scripts/appGMK2.sh

# Restore sw.js build timestamp placeholder for source control
sed -i "s/OpenSprinkler-v$BUILD_TS/OpenSprinkler-v__BUILD_TIMESTAMP__/g" www/sw.js

# Restore the stylesheet placeholder in index.html for source control
sed -i -E "s/(css\/(main|analog)\.css)\?v=$BUILD_TS/\1?v=__CSS_BUILD__/g" www/index.html

# Restore main.js appVersion placeholder for source control
sed -i "s/appVersion: '$APP_VERSION'/appVersion: '0.0.0'/g" www/js/main.js

rm ./platforms/browser/platform_www/plugins/* -R 2>/dev/null
rm ./platforms/browser/www/cordova.js ./platforms/browser/www/cordova_plugins.js 2>/dev/null
#systemctl restart squid

# === Deploy UI to local betaui.opensprinklershop.de (staging) ===
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_DIR="$SCRIPT_DIR/platforms/browser/www/"
BETAUI_TARGET="/srv/www/htdocs/ui-test/www"

if [ ! -d "$SRC_DIR" ]; then
	echo "ERROR: build output not found at $SRC_DIR" >&2
	exit 1
fi

echo "=== Deploying UI to betaui.opensprinklershop.de ($BETAUI_TARGET) ==="
mkdir -p "$BETAUI_TARGET"
# 1. Sync to root (for Standortverwaltung) - exclude versioned folders and dev folder
rsync -a --delete --exclude="/dev/" --exclude="/[0-9]*/" "$SRC_DIR" "$BETAUI_TARGET/"

# 2. Sync to dev folder (as the developer version)
mkdir -p "$BETAUI_TARGET/dev"
rsync -a --delete "$SRC_DIR" "$BETAUI_TARGET/dev/"

chown -R stefan:www "$BETAUI_TARGET" 2>/dev/null || true
echo "=== betaui deploy done ==="

# === IONOS-Deploy von betaui entfernt (2026-07-22) ===
# betaui.opensprinklershop.de wurde aufgeloest; kein IONOS-Mirror mehr.
# Lokales Staging (ui-test/www) oben bleibt fuer die Entwicklung erhalten.
