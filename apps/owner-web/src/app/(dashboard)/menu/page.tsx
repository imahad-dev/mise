"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatPrice } from "ui";
import { ChoiceEditor, type OwnerChoiceGroup } from "../../../components/ChoiceEditor";
import { ServesEditor, type OwnerSize } from "../../../components/ServesEditor";
import { SpiceEditor } from "../../../components/SpiceEditor";
import { useSlugRef, useVenue } from "../../../lib/venue";

interface MenuTranslation {
  language: string;
  name: string;
  description?: string | null;
}

interface OwnerMenuItem {
  id: string;
  restaurant_id: string;
  category: string;
  price: string | number;
  unit_cost: string | number;
  ingredients: string[];
  allergens: string[];
  allergen_verified: boolean;
  dietary_verified: boolean;
  is_vegetarian: boolean;
  is_vegan: boolean;
  is_gluten_free: boolean;
  available: boolean;
  is_pay_forward: boolean;
  choice_groups: OwnerChoiceGroup[];
  serves_min: number | null;
  serves_max: number | null;
  spice_level: number | null;
  sizes: OwnerSize[];
  translations: MenuTranslation[];
}

export default function MenuManagementPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const slugRef = useSlugRef(slug);
  const money = (n: number) => formatPrice(n, venue?.currency ?? "EUR");
  const [items, setItems] = useState<OwnerMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  const loadMenuItems = useCallback(async () => {
    if (!slug) return;
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items`);
      if (!res.ok) {
        throw new Error(`Failed to load menu items (${res.status})`);
      }
      const data: OwnerMenuItem[] = await res.json();
      if (slugRef.current === slug) setItems(data);
    } catch (err: unknown) {
      if (slugRef.current === slug) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (slugRef.current === slug) setLoading(false);
    }
  }, [slug, slugRef]);

  useEffect(() => {
    setItems([]);
    setError(null);
    setLoading(true);
    void loadMenuItems();
  }, [loadMenuItems]);

  const handleToggleAvailable = async (item: OwnerMenuItem) => {
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: !item.available }),
      });
      if (!res.ok) {
        throw new Error(`Failed to update item availability (${res.status})`);
      }
      const updated: OwnerMenuItem = await res.json();
      if (slugRef.current !== slug) return;
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setActionInProgress(null);
    }
  };

  const handleVerify = async (item: OwnerMenuItem) => {
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/${item.id}/verify`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(`Failed to verify item (${res.status})`);
      }
      const updated: OwnerMenuItem = await res.json();
      if (slugRef.current !== slug) return;
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setActionInProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="py-20 text-center">
        <div className="inline-block w-8 h-8 border-2 border-terracotta border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-ink-muted mt-2">Loading menu items...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 bg-danger-bg border border-danger-fg/40 rounded-2xl text-xs text-danger-fg">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-line pb-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Menu Items & <span className="text-terracotta">Verification</span>
          </h1>
          <p className="text-xs text-ink-muted mt-1">
            Manage dish availability, unit costs, and verify allergen & dietary declarations.
          </p>
        </div>
        <span className="text-xs font-mono text-ink-muted">{items.length} items total</span>
      </div>

      <div className="mise-card p-0 divide-y divide-line overflow-hidden">
        {items.map((item) => {
          const primaryName = item.translations[0]?.name || "Unnamed Item";
          const isVerified = item.allergen_verified && item.dietary_verified;
          const isBusy = actionInProgress !== null;

          return (
            <div key={item.id}>
            <div
              className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                !item.available ? "bg-paper opacity-70" : "hover:bg-line"
              }`}
            >
              {/* Item Info */}
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-terracotta">
                    {item.category}
                  </span>
                  <span className="text-ink-muted">•</span>
                  <h2 className="text-sm font-bold text-ink">{primaryName}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted font-mono">
                  <span>Price: €{Number(item.price).toFixed(2)}</span>
                  <span>Unit Cost: <strong className="text-ink">€{Number(item.unit_cost).toFixed(2)}</strong></span>
                  {item.allergens.length > 0 && (
                    <span className="chip chip-contains text-[10px]">
                      Contains: {item.allergens.join(", ")}
                    </span>
                  )}
                </div>

                {/* Verification Flags */}
                <div className="flex items-center gap-2 pt-1">
                  <span
                    className={`chip text-[10px] ${
                      item.allergen_verified ? "chip-safe" : "chip-unverified"
                    }`}
                  >
                    {item.allergen_verified ? "✓ Allergens Verified" : "⚠️ Allergens Unverified"}
                  </span>
                  <span
                    className={`chip text-[10px] ${
                      item.dietary_verified ? "chip-safe" : "chip-unverified"
                    }`}
                  >
                    {item.dietary_verified ? "✓ Dietary Verified" : "⚠️ Dietary Unverified"}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 self-end sm:self-center">
                {/* Available Toggle */}
                <button
                  onClick={() => handleToggleAvailable(item)}
                  disabled={isBusy}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    item.available
                      ? "bg-card text-ink border-line hover:border-ink-muted"
                      : "bg-danger-bg text-danger-fg border-danger-fg hover:bg-danger-bg"
                  }`}
                >
                  {item.available ? "Active (Available)" : "Sold Out (Disabled)"}
                </button>

                {/* Verify Button */}
                {!isVerified ? (
                  <button
                    onClick={() => handleVerify(item)}
                    disabled={isBusy}
                    className="btn-primary !min-h-[44px] !py-1.5 !px-3.5 text-xs"
                  >
                    Verify Item
                  </button>
                ) : (
                  <button
                    onClick={() => handleVerify(item)}
                    disabled={isBusy}
                    title="Re-verify item"
                    className="btn-ghost !min-h-[44px] !py-1.5 !px-3 text-xs"
                  >
                    Re-verify
                  </button>
                )}
              </div>
            </div>
            {slug && (
              <details className="px-5 pb-2">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Serves</summary>
                <ServesEditor
                  key={`${item.serves_min}-${item.serves_max}-${item.sizes.map((z) => `${z.id}:${z.serves_min}:${z.serves_max}`).join(",")}`}
                  slug={slug}
                  itemId={item.id}
                  servesMin={item.serves_min}
                  servesMax={item.serves_max}
                  sizes={item.sizes}
                  onSaved={loadMenuItems}
                />
              </details>
            )}
            {slug && (
              <details className="px-5 pb-2">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Spice</summary>
                <SpiceEditor
                  key={String(item.spice_level)}
                  slug={slug}
                  itemId={item.id}
                  level={item.spice_level}
                  onSaved={loadMenuItems}
                />
              </details>
            )}
            {!item.is_pay_forward && slug && (
              <details className="px-5 pb-5">
                <summary className="cursor-pointer text-sm font-semibold text-ink">
                  Choices ({item.choice_groups.length})
                </summary>
                <ChoiceEditor slug={slug} itemId={item.id} groups={item.choice_groups} money={money} onChanged={loadMenuItems} />
              </details>
            )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
