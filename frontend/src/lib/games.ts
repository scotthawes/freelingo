/** Navigation metadata only; game content and progress belong to the backend. */
interface GameDefinition {
  id: string
  href: `/games/${string}`
  titleKey: string
  descriptionKey: string
}

// Register only implemented games with working routes and localized copy.
export const availableGames: readonly GameDefinition[] = [
  {
    id: 'error-detective',
    href: '/games/error-detective',
    titleKey: 'detectiveTitle',
    descriptionKey: 'detectiveDescription',
  },
  {
    id: 'sentence-order',
    href: '/games/sentence-order',
    titleKey: 'sentenceOrderTitle',
    descriptionKey: 'sentenceOrderDescription',
  },
  {
    id: 'vocabulary-pairs',
    href: '/games/vocabulary-pairs',
    titleKey: 'vocabularyPairsTitle',
    descriptionKey: 'vocabularyPairsDescription',
  },
  {
    id: 'story-chain',
    href: '/games/story-chain',
    titleKey: 'storyTitle',
    descriptionKey: 'storyDescription',
  },
  {
    id: 'spot-difference',
    href: '/games/spot-difference',
    titleKey: 'spotTitle',
    descriptionKey: 'spotDescription',
  },
  {
    id: 'station-announcement',
    href: '/games/station-announcement',
    titleKey: 'stationTitle',
    descriptionKey: 'stationDescription',
  },
  {
    id: 'treasure-hunt',
    href: '/games/treasure-hunt',
    titleKey: 'treasureTitle',
    descriptionKey: 'treasureDescription',
  },
  {
    id: 'interrogation',
    href: '/games/interrogation',
    titleKey: 'interrogationTitle',
    descriptionKey: 'interrogationDescription',
  },
  {
    id: 'place-objects',
    href: '/games/place-objects',
    titleKey: 'placeTitle',
    descriptionKey: 'placeDescription',
  },
  {
    id: 'two-truths',
    href: '/games/two-truths',
    titleKey: 'twoTruthsTitle',
    descriptionKey: 'twoTruthsDescription',
  },
  {
    id: 'qui-est-ce',
    href: '/games/qui-est-ce',
    titleKey: 'quiEstCeTitle',
    descriptionKey: 'quiEstCeDescription',
  },
]
