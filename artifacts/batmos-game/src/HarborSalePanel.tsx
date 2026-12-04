import { Coins, Package, X } from "lucide-react";
import { RESOURCE_EMOJI, RESOURCE_LABELS } from "./inventory-system";
import { HARBOR_SALE_CONTRACTS } from "./harbor-market";
import type { MarketGood, MarketInventory } from "./StorePanel";
import "./HarborSalePanel.css";

interface HarborSalePanelProps {
  inventory: MarketInventory;
  onComplete(good: MarketGood): void;
  onClose(): void;
}

export default function HarborSalePanel({ inventory, onComplete, onClose }: HarborSalePanelProps) {
  return (
    <section className="harbor-sale" role="dialog" aria-modal="true" aria-labelledby="harbor-sale-title" dir="rtl">
      <header className="harbor-sale__header">
        <span className="harbor-sale__mark" aria-hidden="true">⚓</span>
        <div className="harbor-sale__heading">
          <small>تسليم دفعات كاملة</small>
          <h2 id="harbor-sale-title">كشك بيع الميناء</h2>
        </div>
        <div className="harbor-sale__wallet" data-testid="value-harbor-wallet">
          <Coins size={16} aria-hidden="true" />
          <strong>{inventory.coins.toLocaleString("ar")}</strong>
        </div>
        <button className="harbor-sale__close" type="button" onClick={onClose} aria-label="إغلاق كشك البيع" data-testid="button-close-harbor-sale">
          <X size={18} />
        </button>
      </header>

      <main className="harbor-sale__body">
        <div className="harbor-sale__intro">
          <span><Package size={16} aria-hidden="true" /></span>
          <p>أكمل العدد المطلوب من حقيبتك لتسليم الدفعة. لا يقبل الكشك كميات أقل.</p>
        </div>
        <div className="harbor-sale__contracts" aria-label="عقود البيع">
          {HARBOR_SALE_CONTRACTS.map(({ good, quantity, reward }) => {
            const available = inventory[good];
            const progress = Math.min(available, quantity);
            const complete = available >= quantity;
            return (
              <article className={`harbor-sale__contract${complete ? " is-ready" : ""}`} key={good} data-testid={`card-contract-${good}`}>
                <span className="harbor-sale__good-icon" aria-hidden="true">{RESOURCE_EMOJI[good]}</span>
                <div className="harbor-sale__contract-info">
                  <div className="harbor-sale__contract-title">
                    <strong>{RESOURCE_LABELS[good]}</strong>
                    <span>{quantity.toLocaleString("ar")} قطعة</span>
                  </div>
                  <div className="harbor-sale__progress" role="progressbar" aria-label={`تقدم عقد ${RESOURCE_LABELS[good]}`} aria-valuemin={0} aria-valuemax={quantity} aria-valuenow={progress}>
                    <span style={{ width: `${(progress / quantity) * 100}%` }} />
                  </div>
                  <small data-testid={`value-contract-progress-${good}`}>
                    {complete ? "الدفعة جاهزة للتسليم" : `في الحقيبة ${available.toLocaleString("ar")} / ${quantity.toLocaleString("ar")}`}
                  </small>
                </div>
                <div className="harbor-sale__contract-action">
                  <strong className="harbor-sale__reward"><Coins size={13} aria-hidden="true" /> {reward.toLocaleString("ar")}</strong>
                  <button
                    type="button"
                    onClick={() => onComplete(good)}
                    disabled={!complete}
                    aria-label={complete ? `تسليم ${quantity} من ${RESOURCE_LABELS[good]} مقابل ${reward} عملة` : `تحتاج ${quantity - available} إضافية من ${RESOURCE_LABELS[good]}`}
                    data-testid={`button-complete-contract-${good}`}
                  >
                    {complete ? "تسليم" : "ناقص"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </main>
      <footer className="harbor-sale__footer">تبقى القطع الزائدة في حقيبتك بعد تسليم دفعة واحدة.</footer>
    </section>
  );
}
