export type CategoryName =
  | 'Leafy Greens'
  | 'Fruiting Vegetables'
  | 'Roots & Tubers'
  | 'Alliums & Herbs'
  | 'Legumes & Beans'
  | 'Mushrooms'
  | 'Exotic'
  | 'Organic'

export interface Store {
  id: string
  name: string
  location: string
  rating: number
  deliveryArea: string[]
  verified: boolean
  type: 'Farm' | 'Retail' | 'Wholesaler'
  accent: string
}

export interface Product {
  id: number | string
  name: string
  aliases: string[]
  category: CategoryName
  price: number
  unit: string
  stock: number
  storeId: string
  image: string
  rating: number
  organic?: boolean
  fresh?: boolean
  badge?: string
}

export const stores: Store[] = [
  { id: 'green-valley', name: 'Green Valley Farm', location: 'Aburi, Eastern Region', rating: 4.9, deliveryArea: ['East Legon', 'Madina', 'Osu'], verified: false, type: 'Farm', accent: '#1F7A3A' },
  { id: 'adom-market', name: 'Adom Fresh Market', location: 'Madina Market', rating: 4.8, deliveryArea: ['Madina', 'Adenta', 'East Legon'], verified: false, type: 'Retail', accent: '#D63A2F' },
  { id: 'akua-organics', name: 'Akua Organics', location: 'Tema Community 25', rating: 4.7, deliveryArea: ['Tema', 'Spintex', 'East Legon'], verified: false, type: 'Farm', accent: '#4CAF50' },
  { id: 'spintex-produce', name: 'Spintex Produce Hub', location: 'Spintex Road', rating: 4.6, deliveryArea: ['Spintex', 'Osu', 'Labone'], verified: false, type: 'Retail', accent: '#F9B233' },
  { id: 'nana-wholesale', name: 'Nana Wholesale', location: 'Agbogbloshie', rating: 4.8, deliveryArea: ['Accra', 'Tema', 'Kasoa'], verified: false, type: 'Wholesaler', accent: '#14532D' },
  { id: 'maame-harvest', name: 'Maame Harvest', location: 'Kasoa', rating: 4.5, deliveryArea: ['Kasoa', 'Dansoman', 'Mallam'], verified: false, type: 'Wholesaler', accent: '#D63A2F' },
  { id: 'rooted-gh', name: 'Rooted Ghana', location: 'Dodowa', rating: 4.7, deliveryArea: ['Madina', 'Adenta', 'East Legon'], verified: false, type: 'Farm', accent: '#1F7A3A' },
  { id: 'cooked-city', name: 'Cooked City Greens', location: 'Osu', rating: 4.4, deliveryArea: ['Osu', 'Labone', 'Dansoman'], verified: false, type: 'Retail', accent: '#B3261E' },
]

const vegetableSeeds: Array<[string, string[], CategoryName, number, string, string]> = [
  ['Tomatoes', ['tomato', 'timati'], 'Fruiting Vegetables', 18, 'basket', 'photo-1546094096-0df4bcaaa812'],
  ['Garden Eggs', ['aubergine', 'eggplant'], 'Fruiting Vegetables', 14, 'basket', 'photo-1615484477778-ca3b77940c25'],
  ['Green Pepper', ['bell pepper', 'pepper'], 'Fruiting Vegetables', 16, 'piece', 'photo-1563565375-f3fdfdbefa83'],
  ['Red Pepper', ['hot pepper', 'shito pepper'], 'Fruiting Vegetables', 12, 'heap', 'photo-1583119022894-919a68a3d0e3'],
  ['Okro', ['okra'], 'Fruiting Vegetables', 15, 'bunch', 'photo-1604328236434-4394e7d3a02f'],
  ['Cucumber', ['agushi cucumber'], 'Fruiting Vegetables', 10, 'piece', 'photo-1449300079323-02e209d9d3a6'],
  ['Kontomire', ['cocoyam leaves', 'taro leaves'], 'Leafy Greens', 12, 'bunch', 'photo-1576045057995-568f588f82fb'],
  ['Spinach', ['kontomire spinach'], 'Leafy Greens', 11, 'bunch', 'photo-1576045057995-568f588f82fb'],
  ['Lettuce', ['salad lettuce'], 'Leafy Greens', 9, 'piece', 'photo-1622206151226-18ca2c9ab4a1'],
  ['Cabbage', ['green cabbage'], 'Leafy Greens', 18, 'piece', 'photo-1598170845058-32b9d6a5da37'],
  ['Ayoyo', ['jute leaves', 'ewe'], 'Leafy Greens', 8, 'bunch', 'photo-1530836369250-ef72a3f5cda8'],
  ['Spring Onions', ['green onions', 'scallions'], 'Alliums & Herbs', 7, 'bunch', 'photo-1518977676601-b53f82aba655'],
  ['Onions', ['red onion', 'shallot'], 'Roots & Tubers', 28, 'bag', 'photo-1508747703725-719777637510'],
  ['Carrots', ['orange carrot'], 'Roots & Tubers', 22, 'bunch', 'photo-1447175008436-054170c2e979'],
  ['Beetroot', ['beet'], 'Roots & Tubers', 25, 'bunch', 'photo-1526434426615-1abe81efcb0b'],
  ['Cassava', ['manioc'], 'Roots & Tubers', 15, 'bag', 'photo-1594282486552-05b4d4d0e0a0'],
  ['Yam', ['pona', 'white yam'], 'Roots & Tubers', 65, 'tuber', 'photo-1597714026720-8f24cb3c58d0'],
  ['Cocoyam', ['taro'], 'Roots & Tubers', 14, 'bag', 'photo-1589927986089-35812388d1f4'],
  ['Garlic', ['solo garlic'], 'Alliums & Herbs', 9, 'piece', 'photo-1615477392086-fad4a6c3e3a4'],
  ['Ginger', ['fresh ginger'], 'Alliums & Herbs', 8, 'piece', 'photo-1615485925763-86786288908d'],
  ['Basil', ['sweet basil'], 'Alliums & Herbs', 6, 'bunch', 'photo-1618375569909-3c8616cf7733'],
  ['Scent Leaf', ['nchuanwu', 'ewe mint'], 'Alliums & Herbs', 5, 'bunch', 'photo-1607823741690-2e3d7e0f3a9e'],
  ['Cowpeas', ['beans', 'adua'], 'Legumes & Beans', 42, 'bag', 'photo-1564894809611-1742fc40ed80'],
  ['Green Beans', ['string beans'], 'Legumes & Beans', 18, 'bunch', 'photo-1567375698348-5d9d5ae99de0'],
  ['Black-eyed Peas', ['cowpea'], 'Legumes & Beans', 38, 'bag', 'photo-1586201375761-83865001e31c'],
  ['Lentils', ['red lentils'], 'Legumes & Beans', 35, 'bag', 'photo-1585996745919-1d2b3e9e3b72'],
  ['Oyster Mushrooms', ['fungus'], 'Mushrooms', 32, 'pack', 'photo-1504545102780-26774c1bb073'],
  ['Button Mushrooms', ['white mushroom'], 'Mushrooms', 28, 'pack', 'photo-1504545102780-26774c1bb073'],
  ['Broccoli', ['calabrese'], 'Exotic', 34, 'piece', 'photo-1459411621453-7b03977f4bfc'],
  ['Cauliflower', ['white broccoli'], 'Exotic', 38, 'piece', 'photo-1568584711075-3d021a7c3ca3'],
  ['Zucchini', ['courgette'], 'Exotic', 26, 'piece', 'photo-1597362925123-77861d3fbac7'],
  ['Purple Cabbage', ['red cabbage'], 'Exotic', 24, 'piece', 'photo-1594282486552-05b4d4d0e0a0'],
  ['Asparagus', ['asparagus spears'], 'Exotic', 45, 'bunch', 'photo-1515471209610-dae1cfd6dd17'],
  ['Sweet Corn', ['maize', 'corn'], 'Exotic', 12, 'piece', 'photo-1551754655-cd27e38d2076'],
  ['Celery', ['celery sticks'], 'Exotic', 20, 'bunch', 'photo-1587735243615-c03f25aaff15'],
  ['Parsley', ['flat parsley'], 'Alliums & Herbs', 7, 'bunch', 'photo-1584263347416-85a99f9b85d9'],
  ['Kale', ['curly kale'], 'Leafy Greens', 16, 'bunch', 'photo-1524179091875-bf99a9a6af57'],
  ['Turnip', ['turnip roots'], 'Roots & Tubers', 19, 'bunch', 'photo-1598170845058-32b9d6a5da37'],
  ['Radish', ['red radish'], 'Roots & Tubers', 14, 'bunch', 'photo-1584474633933-ecf17f0a1df2'],
  ['Potatoes', ['irish potatoes'], 'Roots & Tubers', 34, 'bag', 'photo-1518977676601-b53f82aba655'],
  ['Sweet Potato', ['yam, orange'], 'Roots & Tubers', 22, 'bag', 'photo-1596097635121-14b63b7a0c19'],
  ['Pumpkin', ['butternut pumpkin'], 'Fruiting Vegetables', 30, 'piece', 'photo-1506917448036-0b2a1d8ce3e7'],
  ['Eggplant', ['garden egg'], 'Fruiting Vegetables', 17, 'piece', 'photo-1615484477778-ca3b77940c25'],
  ['Chillies', ['pepper'], 'Fruiting Vegetables', 10, 'heap', 'photo-1583119022894-919a68a3d0e3'],
  ['Green Beans', ['bush beans'], 'Legumes & Beans', 20, 'bunch', 'photo-1567375698348-5d9d5ae99de0'],
  ['Chives', ['garlic chives'], 'Alliums & Herbs', 8, 'bunch', 'photo-1584263347416-85a99f9b85d9'],
  ['Leeks', ['spring leek'], 'Alliums & Herbs', 18, 'piece', 'photo-1618512496240-a8e3a9c1d6c7'],
  ['Shiitake', ['shiitake mushroom'], 'Mushrooms', 40, 'pack', 'photo-1504545102780-26774c1bb073'],
  ['Enoki', ['golden mushroom'], 'Mushrooms', 36, 'pack', 'photo-1504545102780-26774c1bb073'],
  ['Brussels Sprouts', ['mini cabbage'], 'Exotic', 44, 'pack', 'photo-1459411621453-7b03977f4bfc'],
  ['Artichoke', ['globe artichoke'], 'Exotic', 48, 'piece', 'photo-1597362925123-77861d3fbac7'],
  ['Edamame', ['green soybeans'], 'Legumes & Beans', 32, 'pack', 'photo-1567375698348-5d9d5ae99de0'],
  ['Soybeans', ['soya beans'], 'Legumes & Beans', 36, 'bag', 'photo-1586201375761-83865001e31c'],
  ['Mint', ['spearmint'], 'Alliums & Herbs', 6, 'bunch', 'photo-1584263347416-85a99f9b85d9'],
  ['Dill', ['dill weed'], 'Alliums & Herbs', 8, 'bunch', 'photo-1584263347416-85a99f9b85d9'],
  ['Leeks', ['giant spring onion'], 'Alliums & Herbs', 18, 'bunch', 'photo-1618512496240-a8e3a9c1d6c7'],
  ['Snow Peas', ['sugar peas'], 'Legumes & Beans', 26, 'bunch', 'photo-1567375698348-5d9d5ae99de0'],
  ['Fenugreek', ['methi'], 'Leafy Greens', 10, 'bunch', 'photo-1530836369250-ef72a3f5cda8'],
  ['Nopales', ['cactus paddles'], 'Exotic', 30, 'piece', 'photo-1597362925123-77861d3fbac7'],
  ['Tomatillo', ['husk tomato'], 'Exotic', 27, 'basket', 'photo-1546094096-0df4bcaaa812'],
]

export const products: Product[] = vegetableSeeds.map(([name, aliases, category, price, unit], index) => ({
  id: index + 1,
  name,
  aliases,
  category,
  price,
  unit,
  stock: 8 + ((index * 7) % 92),
  storeId: stores[index % stores.length].id,
  image: category === 'Leafy Greens'
    ? '/images/leafy.webp'
    : category === 'Fruiting Vegetables'
      ? '/images/fruiting.webp'
      : category === 'Roots & Tubers'
        ? '/images/roots.webp'
        : category === 'Alliums & Herbs'
          ? '/images/alliums.webp'
          : category === 'Legumes & Beans'
            ? '/images/legumes.webp'
            : category === 'Mushrooms'
              ? '/images/mushrooms.webp'
              : category === 'Exotic'
                ? '/images/exotic.webp'
                : '/images/organic.webp',
  rating: Number((4.2 + (index % 8) * 0.1).toFixed(1)),
  organic: index % 7 === 0 || index % 11 === 0,
  fresh: index % 4 !== 0,
  badge: index % 9 === 0 ? 'Harvested Today' : index % 13 === 0 ? 'Top Rated' : undefined,
}))

export const categories: Array<{ name: CategoryName; count: number }> = [
  { name: 'Leafy Greens', count: 12 },
  { name: 'Fruiting Vegetables', count: 10 },
  { name: 'Roots & Tubers', count: 11 },
  { name: 'Alliums & Herbs', count: 14 },
  { name: 'Legumes & Beans', count: 7 },
  { name: 'Mushrooms', count: 4 },
  { name: 'Exotic', count: 8 },
  { name: 'Organic', count: 9 },
]
