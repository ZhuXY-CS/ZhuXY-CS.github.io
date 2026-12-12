const recordView = `
  INSERT INTO country_views (country, views) VALUES (?1, 1)
  ON CONFLICT (country) DO UPDATE SET views = views + 1
`;

const recordRegion = `
  INSERT INTO region_views (country, region, views) VALUES (?1, ?2, 1)
  ON CONFLICT (country, region) DO UPDATE SET views = views + 1
`;

export default {
  async fetch(request, env) {
    const {pathname, searchParams} = new URL(request.url);
    const headers = {
      'Access-Control-Allow-Origin': env.SITE_ORIGIN,
      'Cache-Control': 'no-store'
    };

    if (pathname === '/view' && request.method === 'POST') {
      if (request.headers.get('Origin') !== env.SITE_ORIGIN) {
        return new Response(null, {status: 403, headers});
      }

      const country = request.cf?.country;
      const privateMode = request.headers.get('Sec-GPC') === '1' || request.headers.get('DNT') === '1';
      if (!country || !/^[A-Z]{2}$/.test(country) || country === 'XX' ||
          privateMode || request.cf?.botManagement?.verifiedBot) {
        return new Response(null, {status: 204, headers});
      }

      const total = env.VISITS.prepare(recordView).bind(country);
      const region = request.cf.regionCode;
      if (['US', 'CA', 'CN'].includes(country) && /^[A-Z]{2}$/.test(region)) {
        await env.VISITS.batch([total, env.VISITS.prepare(recordRegion).bind(country, region)]);
      } else {
        await total.run();
      }
      return new Response(null, {status: 204, headers});
    }

    if (pathname === '/countries' && request.method === 'GET') {
      const countries = env.VISITS.prepare(
        'SELECT country, views FROM country_views ORDER BY views DESC, country'
      );
      const options = {headers: {...headers, 'Cache-Control': 'public, max-age=120'}};
      if (searchParams.get('regions') === '1') {
        const [totals, breakdown] = await env.VISITS.batch([countries, env.VISITS.prepare(
          'SELECT country, region, views FROM region_views ORDER BY country, views DESC, region'
        )]);
        return Response.json({countries: totals.results, regions: breakdown.results}, options);
      }
      return Response.json((await countries.all()).results, options);
    }

    return new Response(null, {status: 404, headers});
  }
};
