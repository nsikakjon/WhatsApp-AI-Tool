import type { SupabaseClient } from "@supabase/supabase-js";
import { formatNaira } from "../../../core/money.js";
import { priceFacts, priceText } from "../catalogue.js";
import { createSupabaseCatalog } from "../store.js";

// Printed extras for guest list events (invite cards, wristbands, table and
// seat cards, name tags, programmes), sold by a print shop on yarnOga
// (KahnPrints) from its own price list. Its owner marks which products are
// event extras with "addon 3 on" (migration 0100). Hosts see them with
// prices from that price list, and tap through to the print shop's own chat
// to order: its bot quotes from the same prices and sends a pay link.

export interface PrintExtras {
  shopName: string;
  /** The print shop's WhatsApp chat link, with an order message typed in. Null when its number isn't known. */
  chat: string | null;
  /** e.g. "Invite cards: ₦500 each (min. 50)" */
  items: string[];
}

export interface AddonProduct {
  id: string;
  name: string;
  addon: boolean;
}

export interface AddonAdmin {
  products(): Promise<AddonProduct[]>;
  set(productId: string, on: boolean): Promise<void>;
}

/** The print shop's event extras with their prices, or null when no shop has marked any. */
export async function readPrintExtras(db: SupabaseClient): Promise<PrintExtras | null> {
  const { data, error } = await db.from("quote_products").select("name, business_id").eq("event_addon", true).eq("active", true).order("name");
  if (error) throw new Error(`print extras failed: ${error.message}`);
  const first = data?.[0];
  if (!first) return null;
  const businessId = first.business_id as string;
  const names = new Set((data ?? []).filter((p) => p.business_id === businessId).map((p) => (p.name as string).toLowerCase()));
  const { data: shop, error: shopError } = await db.from("quote_businesses").select("name, whatsapp_number").eq("id", businessId).maybeSingle();
  if (shopError) throw new Error(`print shop failed: ${shopError.message}`);
  if (!shop) return null;

  const items = (await createSupabaseCatalog(db, businessId).activeVariants()).flatMap((v) => {
    const product = v.name.split(": ")[0]!.toLowerCase();
    const facts = names.has(product) ? priceFacts(v) : null;
    return facts ? [`${v.name.replace(/: Standard$/i, "")}: ${priceText(facts, formatNaira, "en")}`] : [];
  });
  if (!items.length) return null;
  const digits = (shop.whatsapp_number as string | null)?.replace(/\D/g, "");
  return {
    shopName: shop.name as string,
    chat: digits ? `https://wa.me/${digits}?text=${encodeURIComponent("Hello, I'd like printed extras for my event")}` : null,
    items,
  };
}

export function createSupabaseAddonAdmin(db: SupabaseClient, businessId: string): AddonAdmin {
  return {
    async products() {
      const { data, error } = await db.from("quote_products").select("id, name, event_addon").eq("business_id", businessId).eq("active", true).order("name");
      if (error) throw new Error(`event extras failed: ${error.message}`);
      return (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, addon: Boolean(p.event_addon) }));
    },
    async set(productId, on) {
      const { error } = await db.from("quote_products").update({ event_addon: on, updated_at: new Date().toISOString() }).eq("id", productId).eq("business_id", businessId);
      if (error) throw new Error(`event extra save failed: ${error.message}`);
    },
  };
}
