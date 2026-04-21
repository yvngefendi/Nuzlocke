# Pokelike iOS Wrapper

Native iOS-App, die `https://pokelike.xyz` (alternativ den Cloudflare-Worker-Klon)
via WKWebView einbettet. Basis: [Capacitor](https://capacitorjs.com/) 6.

## Voraussetzungen

- macOS (Apple Silicon oder Intel)
- Xcode 15+ inkl. Command Line Tools
- Node.js 18+ und npm
- CocoaPods (`sudo gem install cocoapods` oder `brew install cocoapods`)
- Apple Developer Account (fuer TestFlight / App Store / echtes Geraet)

## Ersteinrichtung (einmalig, auf dem Mac)

```bash
git clone <dieses-repo>
cd Nuzlocke
git checkout claude/pokelike-web-to-app-lVcfF

npm install
npx cap add ios          # erstellt den ios/-Ordner (Xcode-Projekt)
npx cap sync ios
npx cap open ios         # oeffnet das Workspace in Xcode
```

In Xcode:

1. Team auswaehlen (Signing & Capabilities) und ggf. die Bundle-ID `xyz.pokelike.wrapper` aendern.
2. Geraet oder Simulator waehlen, Run-Button klicken.

## Welche URL wird geladen?

Konfiguriert in `capacitor.config.json` -> `server.url`. Default: `https://pokelike.xyz`.

Umstellen auf den Worker-Klon:

```json
"server": { "url": "https://pokelike-endless.firepec.workers.dev" }
```

Danach:

```bash
npx cap sync ios
```

## App-Icon & Splash

Icons und Splash werden in Xcode unter `App/App/Assets.xcassets/AppIcon.appiconset`
und `App/App/Assets.xcassets/Splash.imageset` abgelegt. Empfehlung:
[`@capacitor/assets`](https://github.com/ionic-team/capacitor-assets) nutzen:

```bash
npm i -D @capacitor/assets
# 1024x1024 Icon als assets/icon.png, 2732x2732 als assets/splash.png ablegen
npx capacitor-assets generate --ios
```

## Distribution

- **TestFlight / Ad-hoc**: funktioniert mit regulaerer Apple-Developer-Mitgliedschaft.
- **App Store**: Apple lehnt reine WebView-Wrapper (Guideline 4.2) und
  Pokemon-Klon-Apps (Markenrecht) mit hoher Wahrscheinlichkeit ab. Fuer private
  Nutzung ist TestFlight empfohlen.

## Rechtlicher Hinweis

Die eingebettete Seite (`pokelike.xyz`) enthaelt Pokemon-Assets, deren Rechte
bei Nintendo/The Pokemon Company liegen. Eine Veroeffentlichung im App Store
oder eine kommerzielle Nutzung ist ohne Lizenz nicht zulaessig. Dieses
Wrapper-Projekt ist ausschliesslich fuer privates Testen gedacht.
