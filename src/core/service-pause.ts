import type { SupabaseClient } from "@supabase/supabase-js";

// The master switch on /dashboard that pauses all of yarnOga at once (migration
// 0105). While it's on, every WhatsApp number answers customers with a short
// "back soon" message, the website chat says the same, and scheduled sends
// (reminders, broadcasts, birthday flyers, monthly charges) wait. It's kept in
// the database so it survives a deploy and needs no Railway change.

export interface ServicePause {
  /** True while yarnOga is paused. Read from the database at most every 15 seconds. */
  isPaused(): Promise<boolean>;
  /** When it was paused, or null when it's running. Always read fresh, for the dashboard. */
  pausedSince(): Promise<Date | null>;
  set(paused: boolean): Promise<void>;
}

export interface ServicePauseStore {
  read(): Promise<{ paused: boolean; changedAt: Date } | null>;
  write(paused: boolean, at: Date): Promise<void>;
}

const FRESH_MS = 15_000;

export function createServicePause(store: ServicePauseStore, opts: { now?: () => Date; log?: Pick<Console, "error"> } = {}): ServicePause {
  const now = () => opts.now?.() ?? new Date();
  const log = opts.log ?? console;
  let known: { paused: boolean; readAt: number } | null = null;
  let warned = false;

  async function pausedSince(): Promise<Date | null> {
    const row = await store.read();
    warned = false;
    known = { paused: Boolean(row?.paused), readAt: now().getTime() };
    return row?.paused ? row.changedAt : null;
  }

  return {
    async isPaused() {
      if (known && now().getTime() - known.readAt < FRESH_MS) return known.paused;
      try {
        await pausedSince();
      } catch (err) {
        // E.g. migration 0105 hasn't been run: keep running as before. Said
        // once, not every 15 seconds, since each error alerts the team.
        if (!warned) log.error("Couldn't check whether yarnOga is paused:", err);
        warned = true;
        known = { paused: known?.paused ?? false, readAt: now().getTime() };
      }
      return known!.paused;
    },
    pausedSince,
    async set(paused) {
      await store.write(paused, now());
      known = { paused, readAt: now().getTime() };
    },
  };
}

export function createSupabaseServicePauseStore(db: SupabaseClient): ServicePauseStore {
  return {
    async read() {
      const { data, error } = await db.from("service_pause").select("paused, changed_at").eq("id", 1).maybeSingle();
      if (error) throw new Error(`Reading the pause switch failed: ${error.message}`);
      return data ? { paused: Boolean(data.paused), changedAt: new Date(data.changed_at as string) } : null;
    },
    async write(paused, at) {
      const { error } = await db.from("service_pause").upsert({ id: 1, paused, changed_at: at.toISOString() });
      if (error) throw new Error(`Saving the pause switch failed: ${error.message}`);
    },
  };
}

export const PAUSED_TEXT =
  "Hello! We're taking a short break and will be back soon. Your message has been saved, so please check back with us a little later. Thank you for your patience.";
export const PAUSED_TEXT_FR =
  "Bonjour ! Nous faisons une courte pause et serons bientôt de retour. Votre message a bien été enregistré, merci de revenir vers nous un peu plus tard. Merci de votre patience.";
