export interface DefaultColourEntry {
  colour: string
  coefficient: number
}

export const DEFAULT_USER_COLOURS: readonly DefaultColourEntry[] = [
  // Circle.ms colours
  { colour: '#00B5FF', coefficient: 2 },
  { colour: '#FF0000', coefficient: 4 },
  { colour: '#FF00FF', coefficient: 2 },
  { colour: '#FF944A', coefficient: 0 },
  { colour: '#FFF700', coefficient: 0 },
  { colour: '#00B54A', coefficient: 1 },
  { colour: '#0000FF', coefficient: 0 },
  // Twitter import default gray
  { colour: '#808080', coefficient: 1 },
  // 3 spare colours
  { colour: '#8B5CF6', coefficient: 1 },
  { colour: '#14B8A6', coefficient: 1 },
  { colour: '#795548', coefficient: 1 },
]
