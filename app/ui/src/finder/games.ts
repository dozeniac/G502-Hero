// Games whose sensitivity setting the finder understands. Any other game is measured instead.

export interface Game {
  name: string;
  /** Degrees the view turns per count at sensitivity 1. */
  yaw: number;
}

export const GAMES: readonly Game[] = [
  { name: "Counter-Strike 2", yaw: 0.022 },
  { name: "Valorant", yaw: 0.07 },
  { name: "Apex Legends", yaw: 0.022 },
  { name: "Overwatch 2", yaw: 0.0066 },
];
