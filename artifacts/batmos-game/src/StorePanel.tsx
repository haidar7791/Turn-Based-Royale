import { useMemo, useState } from "react";
import {
  Apple,
  ArrowDownToLine,
  ArrowUpFromLine,
  Axe,
  Clock3,
  Coins,
  Leaf,
  Minus,
  Package,
  Plus,
  ShoppingBasket,
  Sprout,
  TreeDeciduous,
  Warehouse,
  Wheat,
  X,
} from "lucide-react";
import { STORAGE_BUILD_COST, STORAGE_LABELS, type StorageKind } from "./inventory-system";
import "./StorePanel.css";

export type MarketGood = "wood" | "stone" | "meat" | "wheat" | "corn" | "onion" | "apple" | "orange" | "lemon";
export type FarmKind = "wheat" | "corn" | "onion" | "apple" | "orange" | "lemon";
export interface MarketInventory extends Record<MarketGood, number> { coins: number }
export interface MarketOffer {
  kind: FarmKind;
  title: string;
  category: "field" | "tree";
  price: number;
  productionSeconds: number;
  yieldGood: MarketGood;
}
export interface StorePanelProps {
  inventory: MarketInventory;
  sellPrices: Record<MarketGood, number>;
  offers: MarketOffer[];
  storageLevels: Record<StorageKind, number>;
  placementItem: FarmKind | null;
  onClose(): void;
  onSell(good: MarketGood, quantity: number): void;
  onBuy(kind: FarmKind): void;
  onBuildStorage(kind: StorageKind): void;
  onCancelPlacement(): void;
}

type MarketTab = "sell" | "buy" | "storage";

const GOODS: { kind: MarketGood; title: string; category: string }[] = [
  { kind: "wood", title: "خشب", category: "مواد" },
  { kind: "stone", title: "حجر", category: "مواد" },
  { kind: "meat", title: "لحم", category: "مؤن" },
  { kind: "wheat", title: "قمح", category: "محاصيل" },
  { kind: "corn", title: "ذرة", category: "محاصيل" },
  { kind: "onion", title: "بصل", category: "محاصيل" },
  { kind: "apple", title: "تفاح", category: "ثمار" },
  { kind: "orange", title: "برتقال", category: "ثمار" },
  { kind: "lemon", title: "ليمون", category: "ثمار" },
];

const goodIcons: Record<MarketGood, typeof Axe> = {
  wood: Axe, stone: TreeDeciduous, meat: Leaf, wheat: Wheat, corn: Sprout, onion: Sprout,
  apple: Apple, orange: Apple, lemon: Apple,
};

function formatTime(seconds: number) {
  if (seconds < 60) return `${seconds} ثانية`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes} د و ${remainder} ث` : `${minutes} دقيقة`;
}

export default function StorePanel({
  inventory, sellPrices, offers, storageLevels, placementItem, onClose, onSell, onBuy, onBuildStorage, onCancelPlacement,
}: StorePanelProps) {
  const [tab, setTab] = useState<MarketTab>("sell");
  const [quantities, setQuantities] = useState<Record<MarketGood, number>>(() => ({
    wood: 1, stone: 1, meat: 1, wheat: 1, corn: 1, onion: 1, apple: 1, orange: 1, lemon: 1,
  }));
  const availableGoods = useMemo(() => GOODS.filter(({ kind }) => inventory[kind] > 0), [inventory]);
  const placementOffer = placementItem ? offers.find((offer) => offer.kind === placementItem) : undefined;

  return (
    <section className="batmos-market" dir="rtl" aria-label="سوق المزرعة">
      <header className="batmos-market__header">
        <div className="batmos-market__brand">
          <span className="batmos-market__mark" aria-hidden="true"><ShoppingBasket size={19} /></span>
          <div>
            <p className="batmos-market__eyebrow">مقايضة أهل البرّ</p>
            <h2>سوق المزرعة</h2>
          </div>
        </div>
        <div className="batmos-market__wallet" data-testid="value-wallet-coins" aria-label={`رصيدك ${inventory.coins} قطعة نقدية`}>
          <Coins size={17} aria-hidden="true" />
          <span>{inventory.coins.toLocaleString("ar")}</span>
          <small>قطعة</small>
        </div>
        <button className="batmos-market__close" type="button" onClick={onClose} aria-label="إغلاق السوق" data-testid="button-close-market">
          <X size={18} />
        </button>
      </header>

      {placementItem && (
        <aside className="batmos-market__placement" role="status" data-testid="status-placement-instructions">
          <span className="batmos-market__placement-icon"><Sprout size={18} /></span>
          <div className="batmos-market__placement-copy">
            <strong>اختر موضعًا مناسبًا للغرس</strong>
            <span>{placementOffer?.title ?? GOODS.find((good) => good.kind === placementItem)?.title ?? "الغرس"} جاهز — انقر على أرض المزرعة لوضعه.</span>
          </div>
          <button type="button" className="batmos-market__cancel" onClick={onCancelPlacement} data-testid="button-cancel-placement">إلغاء الغرس</button>
        </aside>
      )}

      <nav className="batmos-market__tabs" aria-label="أقسام السوق">
        <button type="button" onClick={() => setTab("sell")} className={tab === "sell" ? "is-active" : ""} aria-pressed={tab === "sell"} data-testid="button-tab-sell">
          <ArrowUpFromLine size={16} /> بيع المحصول
        </button>
        <button type="button" onClick={() => setTab("buy")} className={tab === "buy" ? "is-active" : ""} aria-pressed={tab === "buy"} data-testid="button-tab-buy">
          <ArrowDownToLine size={16} /> حقول وأشجار
        </button>
        <button type="button" onClick={() => setTab("storage")} className={tab === "storage" ? "is-active" : ""} aria-pressed={tab === "storage"} data-testid="button-tab-storage">
          <Warehouse size={16} /> المخازن
        </button>
      </nav>

      <main className="batmos-market__body" key={tab}>
        {tab === "sell" ? (
          <section aria-labelledby="market-sell-heading">
            <div className="batmos-market__section-heading">
              <div>
                <p className="batmos-market__eyebrow">ما جمعته بيدك</p>
                <h3 id="market-sell-heading">محتويات الحقيبة</h3>
              </div>
              <span className="batmos-market__stock-total" data-testid="value-inventory-count">{availableGoods.reduce((sum, good) => sum + inventory[good.kind], 0).toLocaleString("ar")} غرض</span>
            </div>
            {availableGoods.length === 0 ? (
              <div className="batmos-market__empty" data-testid="status-empty-inventory">
                <span><ShoppingBasket size={22} /></span>
                <strong>الحقيبة خالية الآن</strong>
                <p>اجمع بعض الموارد أو احصد محصولك، ثم عُد للمقايضة.</p>
              </div>
            ) : (
              <div className="batmos-market__goods">
                {availableGoods.map(({ kind, title, category }) => {
                  const Icon = goodIcons[kind];
                  const count = inventory[kind];
                  const quantity = Math.min(count, quantities[kind]);
                  return (
                    <article className="batmos-market__good" key={kind} data-testid={`card-good-${kind}`}>
                      <span className={`batmos-market__good-icon batmos-market__good-icon--${kind}`}><Icon size={19} /></span>
                      <div className="batmos-market__good-info">
                        <div className="batmos-market__good-title"><strong data-testid={`text-good-name-${kind}`}>{title}</strong><small>{category}</small></div>
                        <span className="batmos-market__available" data-testid={`value-inventory-${kind}`}>لديك <b>{count.toLocaleString("ar")}</b></span>
                      </div>
                      <div className="batmos-market__sell-controls">
                        <span className="batmos-market__unit-price" data-testid={`value-sell-price-${kind}`}>{sellPrices[kind].toLocaleString("ar")} <Coins size={12} /></span>
                        <div className="batmos-market__quantity" aria-label={`كمية ${title} للبيع`}>
                          <button type="button" aria-label={`تقليل كمية ${title}`} disabled={quantity <= 1} onClick={() => setQuantities((current) => ({ ...current, [kind]: Math.max(1, quantity - 1) }))} data-testid={`button-decrease-${kind}`}><Minus size={13} /></button>
                          <span data-testid={`value-quantity-${kind}`}>{quantity.toLocaleString("ar")}</span>
                          <button type="button" aria-label={`زيادة كمية ${title}`} disabled={quantity >= count} onClick={() => setQuantities((current) => ({ ...current, [kind]: Math.min(count, quantity + 1) }))} data-testid={`button-increase-${kind}`}><Plus size={13} /></button>
                        </div>
                        <button type="button" className="batmos-market__sell-button" onClick={() => onSell(kind, quantity)} data-testid={`button-sell-${kind}`}>بيع</button>
                        {count > 1 && <button type="button" className="batmos-market__sell-all" onClick={() => onSell(kind, count)} data-testid={`button-sell-all-${kind}`}>الكل</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {availableGoods.length > 0 && <p className="batmos-market__footnote" data-testid="text-market-selling-note">السعر المعروض لكل قطعة. اختر الكمية التي تريد مقايضتها.</p>}
          </section>
        ) : tab === "buy" ? (
          <section aria-labelledby="market-buy-heading">
            <div className="batmos-market__section-heading">
              <div>
                <p className="batmos-market__eyebrow">وسّع مزرعتك</p>
                <h3 id="market-buy-heading">حقول وأشجار</h3>
              </div>
              <span className="batmos-market__offer-count" data-testid="value-offer-count">{offers.length.toLocaleString("ar")} أصناف</span>
            </div>
            {offers.length === 0 ? (
              <div className="batmos-market__empty" data-testid="status-empty-offers">
                <span><Sprout size={22} /></span>
                <strong>لا يوجد غرس معروض</strong>
                <p>سيعرض السوق أصنافًا جديدة عند توفرها.</p>
              </div>
            ) : (
              <div className="batmos-market__offers">
                {offers.map((offer, index) => {
                  const Icon = offer.category === "tree" ? TreeDeciduous : Wheat;
                  const canAfford = inventory.coins >= offer.price;
                  return (
                    <article className={`batmos-market__offer ${!canAfford ? "is-unaffordable" : ""}`} key={`${offer.kind}-${index}`} data-testid={`card-offer-${offer.kind}-${index}`}>
                      <div className={`batmos-market__offer-art batmos-market__offer-art--${offer.category}`}><Icon size={24} /></div>
                      <div className="batmos-market__offer-info">
                        <div className="batmos-market__offer-title"><h4 data-testid={`text-offer-name-${offer.kind}-${index}`}>{offer.title}</h4><span>{offer.category === "tree" ? "شجرة مثمرة" : "حقل زراعي"}</span></div>
                        <div className="batmos-market__offer-details">
                          <span data-testid={`value-production-${offer.kind}-${index}`}><Clock3 size={13} /> {formatTime(offer.productionSeconds)}</span>
                          <span data-testid={`value-yield-${offer.kind}-${index}`}><Leaf size={13} /> ينتج {GOODS.find((good) => good.kind === offer.yieldGood)?.title ?? offer.yieldGood}</span>
                        </div>
                      </div>
                      <div className="batmos-market__purchase">
                        <strong className="batmos-market__offer-price" data-testid={`value-offer-price-${offer.kind}-${index}`}>{offer.price.toLocaleString("ar")} <Coins size={13} /></strong>
                        <button type="button" disabled={!canAfford} onClick={() => onBuy(offer.kind)} data-testid={`button-buy-${offer.kind}-${index}`} aria-label={`${canAfford ? "شراء" : "لا تملك ما يكفي لشراء"} ${offer.title} بسعر ${offer.price}`}>
                          {canAfford ? "شراء" : "لا يكفي"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <p className="batmos-market__footnote" data-testid="text-market-buying-note">تُخصم العملات عند تثبيت الغرس في موضع صالح.</p>
          </section>
        ) : (
          <section aria-labelledby="market-storage-heading">
            <div className="batmos-market__section-heading">
              <div>
                <p className="batmos-market__eyebrow">نظّم مواردك</p>
                <h3 id="market-storage-heading">مبانٍ للتخزين</h3>
              </div>
              <span className="batmos-market__offer-count">السعة 100 لكل مستوى</span>
            </div>
            <div className="batmos-market__offers">
              {(["materials", "produce"] as const).map((kind) => {
                const level = storageLevels[kind];
                const built = level > 0;
                const canAfford = inventory.coins >= STORAGE_BUILD_COST;
                return (
                  <article className={`batmos-market__offer ${!built && !canAfford ? "is-unaffordable" : ""}`} key={kind} data-testid={`card-storage-${kind}`}>
                    <div className="batmos-market__offer-art batmos-market__offer-art--storage">
                      {kind === "materials" ? <Axe size={24} /> : <ShoppingBasket size={24} />}
                    </div>
                    <div className="batmos-market__offer-info">
                      <div className="batmos-market__offer-title"><h4>{STORAGE_LABELS[kind]}</h4><span>{built ? `المستوى ${level}` : "مبنى جديد"}</span></div>
                      <div className="batmos-market__offer-details">
                        <span><Warehouse size={13} /> {built ? `السعة الحالية ${level * 100}` : "سعة ابتدائية 100"}</span>
                        <span><Package size={13} /> {kind === "materials" ? "الخشب والحجر" : "اللحوم والمحاصيل والثمار"}</span>
                      </div>
                    </div>
                    <div className="batmos-market__purchase">
                      <strong className="batmos-market__offer-price">{STORAGE_BUILD_COST.toLocaleString("ar")} <Coins size={13} /></strong>
                      <button
                        type="button"
                        disabled={built || !canAfford}
                        onClick={() => onBuildStorage(kind)}
                        data-testid={`button-build-storage-${kind}`}
                        aria-label={built ? `${STORAGE_LABELS[kind]} مبني` : `شراء وبناء ${STORAGE_LABELS[kind]}`}
                      >
                        {built ? "مبني" : canAfford ? "شراء وبناء" : "لا يكفي"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="batmos-market__footnote">بعد البناء، اقترب من المبنى لفتح المخزن ونقل العناصر. الترقية متاحة من واجهة المخزن.</p>
          </section>
        )}
      </main>
      <footer className="batmos-market__footer">
        <span className="batmos-market__footer-mark"><Leaf size={14} /></span>
        <span data-testid="text-market-footer">من خيرات الأرض، نبني الدار.</span>
      </footer>
    </section>
  );
}
