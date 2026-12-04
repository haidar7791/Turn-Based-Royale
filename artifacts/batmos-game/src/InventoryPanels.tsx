import { useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Coins, Minus, Package, Plus, X } from "lucide-react";
import {
  countResources,
  getBackpackCapacity,
  getStorageCapacity,
  RESOURCE_EMOJI,
  RESOURCE_GOODS,
  RESOURCE_LABELS,
  STORAGE_GOODS,
  STORAGE_LABELS,
  type StorageKind,
  type StorageRecord,
  type StorageTransferDirection,
} from "./inventory-system";
import type { MarketGood, MarketInventory } from "./StorePanel";
import "./InventoryPanels.css";

interface PanelFrameProps {
  title: string;
  subtitle: string;
  icon: string;
  onClose(): void;
  children: ReactNode;
}

function PanelFrame({ title, subtitle, icon, onClose, children }: PanelFrameProps) {
  return (
    <section className="inventory-panel" role="dialog" aria-modal="true" aria-label={title} dir="rtl">
      <header className="inventory-panel__header">
        <span className="inventory-panel__mark" aria-hidden="true">{icon}</span>
        <div className="inventory-panel__heading">
          <small>{subtitle}</small>
          <h2>{title}</h2>
        </div>
        <button className="inventory-panel__close" type="button" onClick={onClose} aria-label="إغلاق">
          <X size={19} />
        </button>
      </header>
      {children}
    </section>
  );
}

interface BackpackPanelProps {
  inventory: MarketInventory;
  level: number;
  upgradeCost: number;
  onUpgrade(): void;
  onClose(): void;
}

export function BackpackPanel({ inventory, level, upgradeCost, onUpgrade, onClose }: BackpackPanelProps) {
  const total = countResources(inventory);
  const capacity = getBackpackCapacity(level);
  const progress = Math.min(100, (total / capacity) * 100);

  return (
    <PanelFrame title="حقيبة الظهر" subtitle={`المستوى ${level}`} icon="🎒" onClose={onClose}>
      <main className="inventory-panel__body">
        <section className="inventory-capacity" aria-label={`الحقيبة تحتوي ${total} من ${capacity}`}>
          <div className="inventory-capacity__labels">
            <strong>السعة المستخدمة</strong>
            <span data-testid="value-backpack-capacity">{total.toLocaleString("ar")} / {capacity.toLocaleString("ar")}</span>
          </div>
          <div className="inventory-capacity__track">
            <span style={{ width: `${progress}%` }} />
          </div>
        </section>

        <div className="inventory-resource-list">
          {RESOURCE_GOODS.map((good) => (
            <article className="inventory-resource" key={good} data-testid={`backpack-item-${good}`}>
              <span className="inventory-resource__emoji" aria-hidden="true">{RESOURCE_EMOJI[good]}</span>
              <strong>{RESOURCE_LABELS[good]}</strong>
              <span className="inventory-resource__count">{inventory[good].toLocaleString("ar")}</span>
            </article>
          ))}
        </div>

        <p className="inventory-panel__note">تُجمع الموارد والمحاصيل هنا أولاً. عند امتلاء الحقيبة يتوقف الجمع حتى تفرغ مساحة.</p>
        <button
          className="inventory-upgrade"
          type="button"
          onClick={onUpgrade}
          disabled={inventory.coins < upgradeCost}
          data-testid="button-upgrade-backpack"
        >
          <span>
            <strong>ترقية إلى المستوى {level + 1}</strong>
            <small>السعة التالية {getBackpackCapacity(level + 1)} قطعة</small>
          </span>
          <b><Coins size={15} /> {upgradeCost.toLocaleString("ar")}</b>
        </button>
      </main>
    </PanelFrame>
  );
}

interface StoragePanelProps {
  kind: StorageKind;
  backpack: MarketInventory;
  backpackLevel: number;
  storage: StorageRecord;
  upgradeCost: number;
  onTransfer(good: MarketGood, direction: StorageTransferDirection, amount: number): void;
  onUpgrade(): void;
  onClose(): void;
}

export function StoragePanel({
  kind, backpack, backpackLevel, storage, upgradeCost, onTransfer, onUpgrade, onClose,
}: StoragePanelProps) {
  const [amounts, setAmounts] = useState<Partial<Record<MarketGood, number>>>({});
  const storageGoods = STORAGE_GOODS[kind];
  const backpackCount = countResources(backpack);
  const backpackCapacity = getBackpackCapacity(backpackLevel);
  const storageCount = countResources(storage.inventory);
  const storageCapacity = getStorageCapacity(storage.level);
  const storageFree = Math.max(0, storageCapacity - storageCount);
  const backpackFree = Math.max(0, backpackCapacity - backpackCount);
  const title = STORAGE_LABELS[kind];

  return (
    <PanelFrame title={title} subtitle={`المستوى ${storage.level}`} icon={kind === "materials" ? "🧰" : "🌿"} onClose={onClose}>
      <main className="inventory-panel__body">
        <section className="inventory-capacity inventory-capacity--storage" aria-label={`المخزن يحتوي ${storageCount} من ${storageCapacity}`}>
          <div className="inventory-capacity__labels">
            <strong>سعة المخزن</strong>
            <span data-testid={`value-storage-capacity-${kind}`}>{storageCount.toLocaleString("ar")} / {storageCapacity.toLocaleString("ar")}</span>
          </div>
          <div className="inventory-capacity__track">
            <span style={{ width: `${storageCapacity ? Math.min(100, (storageCount / storageCapacity) * 100) : 0}%` }} />
          </div>
          <small>مساحة الحقيبة المتاحة: {backpackFree.toLocaleString("ar")} قطعة</small>
        </section>

        <div className="inventory-resource-list inventory-resource-list--storage">
          {storageGoods.map((good) => {
            const bagCount = backpack[good];
            const storedCount = storage.inventory[good];
            const maxDeposit = Math.min(bagCount, storageFree);
            const maxWithdraw = Math.min(storedCount, backpackFree);
            const maxSelectable = Math.max(maxDeposit, maxWithdraw, 1);
            const amount = Math.max(1, Math.min(maxSelectable, Math.floor(amounts[good] ?? 1)));
            return (
              <article className="storage-resource" key={good} data-testid={`storage-item-${kind}-${good}`}>
                <div className="storage-resource__top">
                  <span className="inventory-resource__emoji" aria-hidden="true">{RESOURCE_EMOJI[good]}</span>
                  <strong>{RESOURCE_LABELS[good]}</strong>
                  <span className="storage-resource__counts">
                    الحقيبة <b>{bagCount.toLocaleString("ar")}</b>
                    <span aria-hidden="true">·</span>
                    المخزن <b>{storedCount.toLocaleString("ar")}</b>
                  </span>
                </div>
                <div className="storage-resource__actions">
                  <div className="storage-quantity" aria-label={`كمية ${RESOURCE_LABELS[good]}`}>
                    <button
                      type="button"
                      aria-label={`تقليل كمية ${RESOURCE_LABELS[good]}`}
                      disabled={amount <= 1}
                      onClick={() => setAmounts((current) => ({ ...current, [good]: amount - 1 }))}
                    ><Minus size={13} /></button>
                    <span>{amount.toLocaleString("ar")}</span>
                    <button
                      type="button"
                      aria-label={`زيادة كمية ${RESOURCE_LABELS[good]}`}
                      disabled={amount >= maxSelectable}
                      onClick={() => setAmounts((current) => ({ ...current, [good]: Math.min(maxSelectable, amount + 1) }))}
                    ><Plus size={13} /></button>
                  </div>
                  <button
                    className="storage-select-all"
                    type="button"
                    disabled={maxSelectable <= 1}
                    onClick={() => setAmounts((current) => ({ ...current, [good]: maxSelectable }))}
                    aria-label={`اختيار كل المتاح من ${RESOURCE_LABELS[good]}`}
                  >الكل</button>
                  <button
                    className="storage-transfer storage-transfer--deposit"
                    type="button"
                    disabled={maxDeposit <= 0}
                    onClick={() => onTransfer(good, "deposit", Math.min(amount, maxDeposit))}
                    aria-label={`إيداع ${Math.min(amount, maxDeposit)} من ${RESOURCE_LABELS[good]}`}
                    data-testid={`button-deposit-${good}`}
                  ><ArrowDownToLine size={14} /> إيداع</button>
                  <button
                    className="storage-transfer storage-transfer--withdraw"
                    type="button"
                    disabled={maxWithdraw <= 0}
                    onClick={() => onTransfer(good, "withdraw", Math.min(amount, maxWithdraw))}
                    aria-label={`سحب ${Math.min(amount, maxWithdraw)} من ${RESOURCE_LABELS[good]}`}
                    data-testid={`button-withdraw-${good}`}
                  ><ArrowUpFromLine size={14} /> سحب</button>
                </div>
              </article>
            );
          })}
        </div>

        <button
          className="inventory-upgrade"
          type="button"
          onClick={onUpgrade}
          disabled={backpack.coins < upgradeCost}
          data-testid={`button-upgrade-storage-${kind}`}
        >
          <span>
            <strong>ترقية المخزن إلى المستوى {storage.level + 1}</strong>
            <small>السعة التالية {getStorageCapacity(storage.level + 1)} قطعة</small>
          </span>
          <b><Coins size={15} /> {upgradeCost.toLocaleString("ar")}</b>
        </button>
      </main>
      <footer className="inventory-panel__footer">
        <Package size={14} aria-hidden="true" />
        <span>تُنقل القطع بين الحقيبة وهذا المخزن فقط.</span>
      </footer>
    </PanelFrame>
  );
}
