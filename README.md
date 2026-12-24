# RecycleRadar

> Recycling-center discovery front-end prototype using simulated facility data.

## Overview

RecycleRadar demonstrates a browser workflow for searching and filtering recycling facilities by name, material type, amenities, and a predefined distance value.

The current application uses **sample data only**. It does not connect to a live municipal recycling database, maps provider, or real location service.

## Features

- Search facilities by name
- Filter by material type
- Filter by search radius (1–50 km, supports decimals, or blank for any distance)
- Filter by amenities (Open 24/7, Free Service, Free Parking, Handicap Accessible)
- Display hours, contact details, accepted materials, amenities, and sample ratings
- Keyboard-accessible facility cards and closeable detail panel
- Responsive browser layout
- Recycling guidance and quick tips
- Fixed simulated New York City location display

## Data and limitations

The facility records contain sample names, addresses, phone numbers, coordinates, distances, ratings, hours, and amenities.

The displayed distance is taken directly from each sample record; it is **not calculated from the user's actual location**.

The map area is currently a UI placeholder rather than a live interactive map.

## Run locally

Open `RecycleRadar.html` in a modern browser, or serve the directory:

```bash
python -m http.server 8000
```

Then open:

```text
http://localhost:8000/RecycleRadar.html
```

You can also open the accompanying presentation deck (`RecycleRadar-PPT.html`, or `http://localhost:8000/RecycleRadar-PPT.html` when served locally), which supports arrow keys, `PageUp`/`PageDown`, `Space`, `Home`, and `End` navigation and links back to `RecycleRadar.html`.

## Verification

Run the dependency-free checks with Node.js:

```bash
node --test tests/verify_app.mjs
```

## Roadmap

- Live recycling-facility data
- Geocoded distance calculation
- Real map integration
- Backend search and caching
- Accessibility testing and refinement
- Saved locations/user accounts

## License

See [LICENSE](LICENSE).
