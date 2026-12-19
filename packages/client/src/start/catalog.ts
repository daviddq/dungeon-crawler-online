// Where you can go: the world, the published dungeons and the player's own.
// Without a server (offline mode or server down) the generated world remains,
// the same one the server seeds, with the official crypt.
import { BIOME_LABELS, decodeWorld, generateWorld, OFFICIAL_CRYPT_TILE, worldTile, type World } from '@dungeon/shared';
import { ApiError, type ApiClient, type DungeonSummary } from '../net/api';

export class Catalog {
  world: World | null = null;
  takenPlots: { x: number; y: number }[] = [];
  dungeons: DungeonSummary[] = [];
  mine: DungeonSummary[] = [];
  isAdmin = false;
  loading = false;
  /** The server is not responding: only the crypt is visible. */
  error: string | null = null;
  private seq = 0;

  constructor(
    readonly api: ApiClient,
    private readonly online: boolean,
    private readonly onChange: () => void,
  ) {}

  get(id: string): DungeonSummary | undefined {
    return this.dungeons.find((d) => d.id === id);
  }

  get published(): DungeonSummary[] {
    return this.dungeons.filter((d) => d.isValidated && !d.moderatedAt);
  }

  get moderated(): DungeonSummary[] {
    return this.dungeons.filter((d) => d.moderatedAt);
  }

  biomeLabel(x: number, y: number): string | null {
    const tile = this.world && worldTile(this.world, x, y);
    return tile ? BIOME_LABELS[tile.biome] : null;
  }

  /** Plot of a dungeon ('' = the crypt), or null if it is not on the map. */
  plotOf(id: string): { x: number; y: number } | null {
    if (id === '') return OFFICIAL_CRYPT_TILE;
    const d = this.get(id);
    return d && d.tileX !== null && d.tileY !== null ? { x: d.tileX, y: d.tileY } : null;
  }

  async refresh(): Promise<void> {
    if (!this.online) {
      this.world ??= generateWorld();
      this.onChange();
      return;
    }
    const seq = ++this.seq;
    this.loading = true;
    this.onChange();
    try {
      const session = await this.api.checkSession();
      const isAdmin = session?.isAdmin === true;
      const [published, mine, removed, world] = await Promise.all([
        this.api.listPublished(),
        session ? this.api.listMine() : Promise.resolve([]),
        isAdmin ? this.api.listModerated() : Promise.resolve([]),
        this.api.getWorld().catch(() => null),
      ]);
      if (seq !== this.seq) return;
      this.isAdmin = isAdmin;
      this.mine = mine;
      this.dungeons = [...new Map([...published, ...mine, ...removed].map((d) => [d.id, d])).values()];
      if (world) {
        this.world ??= decodeWorld(world.world);
        this.takenPlots = world.taken;
      }
      this.error = null;
    } catch (err) {
      if (seq !== this.seq) return;
      this.isAdmin = false;
      this.mine = [];
      this.dungeons = [];
      this.error = err instanceof ApiError && err.status !== 0 ? err.message : 'Could not reach the server.';
    }
    this.world ??= generateWorld();
    this.loading = false;
    this.onChange();
  }
}
