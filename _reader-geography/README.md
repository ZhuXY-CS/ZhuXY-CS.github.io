# Reader Geography

The homepage records one page view per visible page load unless the browser sends a privacy opt-out. The Worker stores cumulative country counts in D1 and, for US, CA and CN, separate counts by first-level region when available. No IP addresses or individual records are stored. The public summary counts views, never unique people.

To initialize or upgrade the configured database before deploying the Worker, run `npx wrangler d1 execute zhuxy-reader-geography --remote --file schema.sql` in this directory. Deploy with `npx wrangler deploy`. The homepage uses `reader_geography_url` in `_config.yml`.

The simplified outlines in `assets/data/reader-countries.json` were derived from [Natural Earth 1:110m country boundaries v5.1.2](https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson). Marker positions use the label coordinates from the 1:50m data, with the 1:110m data as a fallback. The fourth field is the palette index for each outline. Outlines that share at least two vertices use different palette indices.

The original `/countries` endpoint still returns country totals. With `?regions=1` it returns both `countries` and `regions`. Regional views are a subset of country totals. Earlier views and visits with no usable region remain in the country total only. The map uses representative points from the Natural Earth v5.1.2 1:50m admin-1 dataset in `assets/data/reader-regions.json`, not visitors' coordinates.
