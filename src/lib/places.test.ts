import { describe, expect, it } from 'vitest';
import { chainOf, distanceKm, overpassQuery, parseAreas, parseStores } from './places';

describe('nearby stores', () => {
  it('measures distance', () => {
    // These two points are about 13 km apart.
    expect(distanceKm(-19.259, 146.818, -19.14, 146.818)).toBeGreaterThan(12);
    expect(distanceKm(-19.259, 146.818, -19.14, 146.818)).toBeLessThan(15);
  });

  it('reads Nominatim places', () => {
    const areas = parseAreas([
      {
        lat: '-19.26',
        lon: '146.78',
        display_name: 'Southport, Gold Coast, Queensland, 4215, Australia',
        address: { suburb: 'Southport', state: 'Queensland', postcode: '4215' },
      },
    ]);
    expect(areas).toEqual([{ label: 'Southport QLD 4215', lat: -19.26, lon: 146.78 }]);
  });

  it('recognises the chains and skips Coles Express', () => {
    expect(chainOf({ brand: 'Coles', name: 'Coles' })).toBe('coles');
    expect(chainOf({ name: 'Woolworths Metro' })).toBe('woolworths');
    expect(chainOf({ brand: 'ALDI' })).toBe('aldi');
    expect(chainOf({ name: 'Coles Express' })).toBeUndefined();
    // 0.10.3: IGA is one of Restock's supermarkets now.
    expect(chainOf({ name: 'IGA Labrador' })).toBe('iga');
    // 0.11.3: Foodworks is one too.
    expect(chainOf({ name: 'Foodworks' })).toBe('foodworks');
    expect(chainOf({ name: 'Corner Mart' })).toBeUndefined();
  });

  it('reads Overpass results, nearest first, with a suburb in the name', () => {
    const stores = parseStores(
      {
        elements: [
          {
            type: 'way',
            center: { lat: -19.24, lon: 146.84 },
            tags: { shop: 'supermarket', brand: 'Coles', name: 'Coles', 'addr:suburb': 'Labrador' },
          },
          { type: 'node', lat: -19.25, lon: 146.79, tags: { shop: 'supermarket', brand: 'ALDI', name: 'ALDI Ashmore' } },
          { type: 'node', lat: -19.25, lon: 146.79, tags: { shop: 'supermarket', name: 'Corner Mart' } },
        ],
      },
      { lat: -19.26, lon: 146.78 },
    );
    expect(stores.map((s) => s.name)).toEqual(['ALDI Ashmore', 'Coles Labrador']);
    expect(stores[0].km).toBeLessThan(stores[1].km);
  });

  it('builds a valid Overpass query', () => {
    const q = overpassQuery(-19.26, 146.78, 25000);
    expect(q).toContain('nwr["shop"="supermarket"](around:25000,-19.26000,146.78000)');
    expect(q).not.toContain('~'); // no slow regex matching
  });
});
