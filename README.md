# MIŁOSZYCECO GeoMonitor

Repozytorium aplikacji informacyjnej i poglądowej. Wersja importowana: 1.0.1 (29.11.2026).

Aplikacja statyczna. Docelowy katalog publikacyjny: `dist/`. Dane należy weryfikować z dokumentacją urzędową gminy. Projekt planu ogólnego nie zmienia automatycznie obowiązujących MPZP.

## Uruchomienie i publikacja

Jeden raster źródłowy zapisano bezstratnie w trzech częściach poza katalogiem publicznym ze względu na ograniczenie przesyłania. Polecenie `node scripts/restore-raster.cjs` odtwarza oryginalny plik PNG i sprawdza jego SHA-256. Wymaga Node.js; nie wymaga instalacji pakietów. Następnie udostępnij katalog `dist/` przez serwer HTTP, np. `python -m http.server 8000 --directory dist`.

Netlify: konfiguracja `netlify.toml` automatycznie wykonuje powyższe polecenie przed publikacją. Nie opublikowano nowej wersji przez samo utworzenie repozytorium.

Przeniesiono wyłącznie zawartość publikacyjnego katalogu `dist/`, nie wewnętrzne dokumenty i archiwa projektu.
