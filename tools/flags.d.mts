export interface Flags {
  tftRiotApi: boolean;
  tftStatsPublic: boolean;
  source: 'riot' | 'fixtures';
  deployEnv: string;
}
export function readFlags(env?: Record<string, string | undefined>): Flags;
export function tftIndexable(flags: Flags): boolean;
