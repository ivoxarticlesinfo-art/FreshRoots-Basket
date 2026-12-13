export type Language = 'EN' | 'TW'

export const translations = {
  EN: {
    freshFromFarms: "Fresh from Ghana's farms",
    heroTitle: 'Fresh vegetables, delivered to you.',
    heroSubtitle: 'From trusted farms and markets near you, straight to your kitchen.',
    searchPlaceholder: 'What are you looking for?',
    search: 'Search',
  },
  TW: {
    freshFromFarms: 'Nnɔma foforo fi Ghana afuo mu',
    heroTitle: 'Nnɔkɔ yefome, wɔde ba wo fie.',
    heroSubtitle: 'Fi afuo ne mfie a wodɔ so, kɔ wo adan mu.',
    searchPlaceholder: 'Dɛn na worehwehwɛ?',
    search: 'Hwehwɛ',
  },
} as const
