import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ArrowDownToLine, Coins, Trash2, X } from "lucide-react";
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
        <button className="inventory-panel__close" type="button" onClick={onClose} aria-label="إغلاق" data-inventory-protected>
          <X size={19} />
        </button>
      </header>
      {children}
    </section>
  );
}

type DragSource = "backpack" | "storage";
type InventoryDropZone = "backpack" | "storage";

interface DragPayload {
  good: MarketGood;
  amount: number;
  source: DragSource;
}

interface DragState extends DragPayload {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
}

function useResourceDrag({
  payload,
  enabled,
  onDrop,
  onDiscard,
}: {
  payload: DragPayload;
  enabled: boolean;
  onDrop?: (payload: DragPayload, destination: InventoryDropZone) => void;
  onDiscard?: (good: MarketGood, amount: number) => void;
}) {
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0) return;
    event.preventDefault();
    dragRef.current = {
      ...payload,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.moved) return;
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return;
    drag.moved = true;
    setDragging(true);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (!drag.moved) return;

    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (target?.closest("[data-inventory-protected]")) return;
    const zone = target?.closest<HTMLElement>("[data-inventory-dropzone]")?.dataset.inventoryDropzone;
    if (zone === "backpack" || zone === "storage") {
      onDrop?.({ good: drag.good, amount: drag.amount, source: drag.source }, zone);
      return;
    }
    if (drag.source === "backpack" && onDiscard && !target?.closest("[data-inventory-item]")) {
      onDiscard(drag.good, drag.amount);
    }
  };

  const onPointerCancel = () => {
    dragRef.current = null;
    setDragging(false);
  };

  return { dragging, onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}

interface ResourceRowProps {
  good: MarketGood;
  count: number;
  source: DragSource;
  canDrag: boolean;
  testId: string;
  sublabel?: string;
  onDrop?: (payload: DragPayload, destination: InventoryDropZone) => void;
  onDiscard?: (good: MarketGood, amount: number) => void;
  onActivate?: () => void;
}

function ResourceRow({
  good, count, source, canDrag, testId, sublabel, onDrop, onDiscard, onActivate,
}: ResourceRowProps) {
  const drag = useResourceDrag({
    payload: { good, amount: count, source },
    enabled: canDrag && count > 0,
    onDrop,
    onDiscard,
  });

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key === "Enter" || event.key === " ") && onActivate && canDrag) {
      event.preventDefault();
      onActivate();
    } else if ((event.key === "Delete" || event.key === "Backspace") && onDiscard) {
      event.preventDefault();
      onDiscard(good, count);
    }
  };

  return (
    <article
      className={`inventory-resource${canDrag ? " inventory-resource--draggable" : " inventory-resource--unavailable"}${drag.dragging ? " is-dragging" : ""}`}
      data-inventory-item={good}
      data-testid={testId}
      aria-label={`${RESOURCE_LABELS[good]}، الكمية ${count}`}
      aria-roledescription={canDrag ? "عنصر قابل للسحب" : undefined}
      aria-disabled={!canDrag}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
      onKeyDown={onKeyDown}
      tabIndex={canDrag || onDiscard ? 0 : -1}
    >
      <span className="inventory-resource__emoji" aria-hidden="true">{RESOURCE_EMOJI[good]}</span>
      <strong>{RESOURCE_LABELS[good]}</strong>
      {sublabel && <small className="inventory-resource__sublabel">{sublabel}</small>}
      <span className="inventory-resource__count">{count.toLocaleString("ar")}</span>
      {onDiscard && (
        <button
          className="inventory-resource__discard"
          type="button"
          onClick={() => onDiscard(good, count)}
          onPointerDown={event => event.stopPropagation()}
          aria-label={`التخلص من كل ${RESOURCE_LABELS[good]}`}
          data-inventory-protected
          data-testid={`button-discard-${good}`}
        ><Trash2 size={14} /></button>
      )}
      {drag.dragging && <span className="inventory-resource__drag-hint" aria-hidden="true">أفلت للنقل</span>}
    </article>
  );
}

interface BackpackPanelProps {
  inventory: MarketInventory;
  level: number;
  upgradeCost: number;
  onDiscard(good: MarketGood, amount: number): void;
  onUpgrade(): void;
  onClose(): void;
}

export function BackpackPanel({ inventory, level, upgradeCost, onDiscard, onUpgrade, onClose }: BackpackPanelProps) {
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

        <div className="inventory-resource-list" data-inventory-dropzone="backpack" aria-label="محتويات الحقيبة">
          {RESOURCE_GOODS.filter(good => inventory[good] > 0).map(good => (
            <ResourceRow
              key={good}
              good={good}
              count={inventory[good]}
              source="backpack"
              canDrag
              testId={`backpack-item-${good}`}
              onDiscard={onDiscard}
            />
          ))}
          {total === 0 && <p className="inventory-empty" data-testid="status-empty-backpack">الحقيبة فارغة حالياً.</p>}
        </div>

        <p className="inventory-panel__note">اسحب العنصر خارج قائمة الحقيبة للتخلص من كامل رزمته، أو استخدم زر الحذف بجانبه.</p>
        <button
          className="inventory-upgrade"
          type="button"
          onClick={onUpgrade}
          data-inventory-protected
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
  const storageGoods = STORAGE_GOODS[kind];
  const backpackCount = countResources(backpack);
  const backpackCapacity = getBackpackCapacity(backpackLevel);
  const storageCount = countResources(storage.inventory);
  const storageCapacity = getStorageCapacity(storage.level);
  const storageFree = Math.max(0, storageCapacity - storageCount);
  const backpackFree = Math.max(0, backpackCapacity - backpackCount);
  const storedGoods = RESOURCE_GOODS.filter(good => storage.inventory[good] > 0);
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
          <small>المتاح: {storageFree.toLocaleString("ar")} في المخزن · {backpackFree.toLocaleString("ar")} في الحقيبة</small>
        </section>

        <section className="storage-inventory-section" aria-labelledby="storage-inventory-title">
          <h3 id="storage-inventory-title">المخزن</h3>
          <div className="inventory-resource-list inventory-resource-list--storage" data-inventory-dropzone="storage" aria-label="العناصر الموجودة في المخزن">
            {storedGoods.map(good => (
              <ResourceRow
                key={good}
                good={good}
                count={storage.inventory[good]}
                source="storage"
                canDrag
                sublabel={storageGoods.includes(good) ? undefined : "اسحبه للحقيبة"}
                testId={`storage-item-${kind}-${good}`}
                onDrop={(payload, destination) => {
                  if (payload.source === "storage" && destination === "backpack") {
                    onTransfer(payload.good, "withdraw", payload.amount);
                  }
                }}
                onActivate={() => onTransfer(good, "withdraw", storage.inventory[good])}
              />
            ))}
            {storedGoods.length === 0 && <p className="inventory-empty" data-testid={`status-empty-storage-${kind}`}>لا توجد عناصر في المخزن. اسحب رزمة من الحقيبة إلى هنا.</p>}
          </div>
        </section>

        <section className="storage-inventory-section" aria-labelledby="backpack-inventory-title">
          <h3 id="backpack-inventory-title">الحقيبة</h3>
          <div className="inventory-resource-list inventory-resource-list--storage" data-inventory-dropzone="backpack" aria-label="العناصر الموجودة في الحقيبة">
            {RESOURCE_GOODS.filter(good => backpack[good] > 0).map(good => {
              const accepted = storageGoods.includes(good);
              return (
                <ResourceRow
                  key={good}
                  good={good}
                  count={backpack[good]}
                  source="backpack"
                  canDrag={accepted}
                  sublabel={accepted ? undefined : "غير مقبول في هذا المخزن"}
                  testId={`backpack-item-${good}`}
                  onDrop={(payload, destination) => {
                    if (payload.source === "backpack" && destination === "storage" && storageGoods.includes(payload.good)) {
                      onTransfer(payload.good, "deposit", payload.amount);
                    }
                  }}
                  onActivate={accepted ? () => onTransfer(good, "deposit", backpack[good]) : undefined}
                />
              );
            })}
            {backpackCount === 0 && <p className="inventory-empty" data-testid="status-empty-storage-backpack">الحقيبة فارغة حالياً.</p>}
          </div>
        </section>

        <button
          className="inventory-upgrade"
          type="button"
          onClick={onUpgrade}
          data-inventory-protected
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
        <ArrowDownToLine size={14} aria-hidden="true" />
        <span>اسحب الرزمة بين القائمتين لنقلها؛ يمكن نقل العناصر المقبولة فقط.</span>
      </footer>
    </PanelFrame>
  );
}
