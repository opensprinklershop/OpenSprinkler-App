#!/bin/bash
# Promote betaui staging -> ui production.
# Usage: ./buildwebdeploy.sh [release_version]
# Example: ./buildwebdeploy.sh 2.4.2

set -e

SRC_DIR="/srv/www/htdocs/ui-test/www"
DST_DIR="/srv/www/htdocs/ui-live/www"

if [ ! -d "$SRC_DIR" ]; then
	echo "ERROR: betaui source not found at $SRC_DIR" >&2
	echo "Run ./buildweb.sh first to populate it." >&2
	exit 1
fi

resolve_release_version() {
	# 1) Explicit arg has priority.
	if [ -n "$1" ]; then
		echo "$1"
		return
	fi

	# 2) Optional env fallback.
	if [ -n "$RELEASE_VER" ]; then
		echo "$RELEASE_VER"
		return
	fi

	# 3) Optional legacy fallback: only when explicitly enabled.
	# This avoids accidentally reusing stale catalog versions (e.g. 2.4.0.213).
	if [ "${AUTO_RELEASE_FROM_CATALOG:-0}" = "1" ]; then
		local catalog="$SRC_DIR/versions.json"
		if [ -f "$catalog" ]; then
			node -e '
				try {
					const fs = require("fs");
					const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
					if (!Array.isArray(data.versions)) process.exit(0);
					const ver = data.versions.find(v => typeof v === "string" && v !== "dev");
					if (ver) process.stdout.write(ver);
				} catch (_) {}
			' "$catalog"
		fi
	fi
}

echo "=== Promoting betaui -> ui ($DST_DIR) ==="
mkdir -p "$DST_DIR"

# 1. Update/copy the root "Standortverwaltung" (from the root of build output)
# Keep live versions.json stable: it is managed by release promotions, not by
# every dev deploy from ui-test.
rsync -a --delete --exclude="/dev/" --exclude="/[0-9]*/" --exclude="/versions.json" "$SRC_DIR/" "$DST_DIR/"

# Bootstrap versions.json on first deploy if ui-live does not have one yet.
if [ ! -f "$DST_DIR/versions.json" ] && [ -f "$SRC_DIR/versions.json" ]; then
	cp "$SRC_DIR/versions.json" "$DST_DIR/versions.json"
fi

# 2. Update/copy the dev version.
mkdir -p "$DST_DIR/dev"
rsync -a --delete "$SRC_DIR/dev/" "$DST_DIR/dev/"

# 3. Create/update release folder in ui-live for each release.
RELEASE_VER="$(resolve_release_version "$1")"
if [ -n "$RELEASE_VER" ]; then
	case "$RELEASE_VER" in
		*[!0-9.]* )
			echo "WARN: Release version '$RELEASE_VER' has unexpected format. Skip release folder creation." >&2
			;;
		* )
			echo "=== Creating Release Version: $RELEASE_VER ==="
			RELEASE_DIR="$DST_DIR/$RELEASE_VER"
			mkdir -p "$RELEASE_DIR"
			rsync -a --delete "$SRC_DIR/dev/" "$RELEASE_DIR/"

			# Ensure versions.json exists before registration.
			VERSIONS_JSON="$DST_DIR/versions.json"
			if [ ! -f "$VERSIONS_JSON" ]; then
				if [ -f "$SRC_DIR/versions.json" ]; then
					cp "$SRC_DIR/versions.json" "$VERSIONS_JSON"
				else
					echo '{"versions":["dev"],"default":"dev"}' > "$VERSIONS_JSON"
				fi
			fi

			if [ -f "$VERSIONS_JSON" ]; then
				echo "=== Registering version $RELEASE_VER in versions.json ==="
				node -e '
					const fs = require("fs");
					const file = process.argv[1];
					const releaseVer = process.argv[2];
					const data = JSON.parse(fs.readFileSync(file, "utf8"));
					if (!Array.isArray(data.versions)) data.versions = [];
					if (!data.versions.includes(releaseVer)) {
						const devIndex = data.versions.indexOf("dev");
						if (devIndex !== -1) {
							data.versions.splice(devIndex + 1, 0, releaseVer);
						} else {
							data.versions.unshift(releaseVer);
						}
						fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
						console.log("Registered " + releaseVer + " in versions.json");
					} else {
						console.log(releaseVer + " already registered in versions.json");
					}
				' "$VERSIONS_JSON" "$RELEASE_VER"
			fi
			;;
	esac
else
	echo "INFO: No release version specified/detected. Updated root + dev only."
fi

# 4. Signed file lists for the self-updating snapshot copies in the mobile apps
# (www/js/ui-updater.js). The versioned folders are deployed byte-identical (the
# minify step below leaves them alone), so the hashes match what is served. An
# unchanged snapshot keeps its list; without the signing key nothing is written
# and the apps keep their bundled snapshots.
echo "=== Signing snapshot file lists ==="
node "$(cd "$(dirname "$0")" && pwd)/scripts/gen-ui-filelist.js" "$DST_DIR" ||
	echo "WARN: file list generation failed, apps keep their bundled snapshots." >&2

chown -R stefan:www "$DST_DIR" 2>/dev/null || true
echo "=== ui deploy done ==="


# === Deploy nach IONOS ===
SCRIPT_DIR_IONOS="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$SCRIPT_DIR_IONOS/deploy-ionos.inc" ]; then
	. "$SCRIPT_DIR_IONOS/deploy-ionos.inc"
	# Minifizierte Dist erzeugen (terser/cleancss); bei Fehler Fallback auf DST_DIR
	DEPLOY_SRC="$DST_DIR"
	if [ -x "$SCRIPT_DIR_IONOS/minify-dist.sh" ]; then
		echo "=== Minifiziere JS/CSS fuer Deploy ==="
		MINDIR="$("$SCRIPT_DIR_IONOS/minify-dist.sh" "$DST_DIR" | tail -1)"
		if [ -n "$MINDIR" ] && [ -d "$MINDIR" ]; then
			DEPLOY_SRC="$MINDIR"
			echo "  -> minifizierte Version: $MINDIR"
			# JS zu einer Datei buendeln (reduziert ~47 Requests -> 3, entlastet Webspace)
			if [ -f "$SCRIPT_DIR_IONOS/bundle-dist.js" ]; then
				echo "=== Buendle JS (bundle-dist.js) ==="
				if node "$SCRIPT_DIR_IONOS/bundle-dist.js" "$MINDIR"; then
					echo "  -> gebuendelte Version wird deployt"
				else
					echo "  WARN: Bundling fehlgeschlagen, deploye minifiziert (unbundled)." >&2
				fi
			fi
		else
			echo "  WARN: Minifizierung fehlgeschlagen, deploye unminifiziert." >&2
		fi
	fi
	# OS-UI-Webspace: ui.opensprinklershop.de (eigenes Webprojekt)
	# Primaer HTTPS-Upload ("Selbst-Update"-Endpoint), Fallback SSH/rsync.
	if type ionos_deploy >/dev/null 2>&1; then
		ionos_deploy "$DEPLOY_SRC/"
	else
		ionos_mirror_osui "$DEPLOY_SRC/"
	fi
fi

# === Preload-Header der Release-Snapshots (nginx auf dem io-VPS) ===
# Laedt die Skripte der Snapshots parallel, ohne deren signierte index.html zu
# aendern. Bei einem Konfigurationsfehler bleibt die bisherige Datei aktiv.
if [ "${DEPLOY_IONOS:-1}" != "0" ] && [ "${IONOS_KEYAUTH_OK:-0}" = "1" ]; then
	echo "=== Preload-Header aktualisieren ==="
	PRELOAD_CONF="$(mktemp)"
	if node "$SCRIPT_DIR_IONOS/scripts/gen-preload-conf.js" "$DST_DIR" >"$PRELOAD_CONF" 2>/dev/null &&
		$IONOS_RSYNC_SSH "$IONOS_OSUI_USER@$IONOS_OSUI_HOST" '
			C=/etc/nginx/conf.d/osui-preload.conf
			cat >/tmp/osui-preload.new && [ -s /tmp/osui-preload.new ] || exit 1
			[ -f "$C" ] || { echo "  $C fehlt, vhost nicht eingerichtet"; exit 1; }
			cmp -s /tmp/osui-preload.new "$C" && { echo "  unveraendert"; exit 0; }
			cp -a "$C" /root/osui-preload.old && cat /tmp/osui-preload.new >"$C"
			if nginx -t 2>/dev/null; then systemctl reload nginx && echo "  aktiv"; else
				cat /root/osui-preload.old >"$C"; echo "  nginx -t fehlgeschlagen, alter Stand bleibt"; exit 1
			fi' <"$PRELOAD_CONF"; then :; else
		echo "  WARN: Preload-Header nicht aktualisiert (UI laeuft, laedt nur langsamer)." >&2
	fi
	rm -f "$PRELOAD_CONF"
fi
