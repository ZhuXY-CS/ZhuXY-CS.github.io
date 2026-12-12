CREATE TABLE IF NOT EXISTS country_views (
  country TEXT PRIMARY KEY CHECK (length(country) = 2),
  views INTEGER NOT NULL CHECK (views > 0)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS region_views (
  country TEXT NOT NULL CHECK (country IN ('US', 'CA', 'CN')),
  region TEXT NOT NULL CHECK (length(region) = 2),
  views INTEGER NOT NULL CHECK (views > 0),
  PRIMARY KEY (country, region)
) WITHOUT ROWID;
