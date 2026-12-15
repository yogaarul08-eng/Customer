from __future__ import annotations

from typing import Any


def classify_risk_tier(
    churn_probability: float,
    thresholds: dict[str, float] | None = None,
) -> str:
    crit = float((thresholds or {}).get("critical_min", 0.75))
    high = float((thresholds or {}).get("high_min", 0.55))
    med = float((thresholds or {}).get("medium_min", 0.35))
    if churn_probability >= crit:
        return "Critical"
    if churn_probability >= high:
        return "High"
    if churn_probability >= med:
        return "Medium"
    return "Low"


def _extract_monthly_revenue(features: dict[str, Any]) -> float:
    for key in ("monthly_charges", "mrr", "monthly_spend", "monthly_revenue", "MonthlyCharges"):
        val = features.get(key)
        if val is not None:
            try:
                num = float(val)
                if num > 0:
                    return num
            except (TypeError, ValueError):
                pass

    for key in ("arr", "annual_revenue", "total_charges", "TotalCharges"):
        val = features.get(key)
        if val is not None:
            try:
                num = float(val)
                if num > 0:
                    if "arr" in key or "annual" in key:
                        return num / 12.0
                    tenure = float(features.get("tenure_months") or features.get("tenure") or 12.0)
                    return num / max(tenure, 1.0)
            except (TypeError, ValueError):
                pass
    return 65.0  # sensible fallback if dataset lacks revenue column


def estimate_clv_and_risk(
    features: dict[str, Any],
    churn_probability: float,
    horizon_months: int = 36,
    monthly_discount_rate: float = 0.008,
    gross_margin: float = 0.78,
) -> dict[str, float]:
    """
    Probabilistic discounted Customer Lifetime Value over a 36-month horizon.
    Converts 12-month/horizon churn probability to an effective monthly hazard rate
    and discounts expected gross margin by survival (1 - h)^t.
    """
    monthly_rev = _extract_monthly_revenue(features)
    monthly_margin = monthly_rev * gross_margin

    # Map churn probability to monthly hazard bounded to avoid division blowups
    p_clamped = min(max(float(churn_probability), 0.02), 0.96)
    monthly_hazard = 1.0 - (1.0 - p_clamped) ** (1.0 / 12.0)

    expected_clv = 0.0
    survival = 1.0
    for t in range(1, horizon_months + 1):
        survival *= 1.0 - monthly_hazard
        expected_clv += (monthly_margin * survival) / ((1.0 + monthly_discount_rate) ** t)

    revenue_at_risk = expected_clv * p_clamped
    return {
        "monthly_revenue": round(monthly_rev, 2),
        "estimated_clv": round(expected_clv, 2),
        "revenue_at_risk": round(revenue_at_risk, 2),
    }


def generate_retention_recommendations(
    external_customer_id: str,
    features: dict[str, Any],
    churn_probability: float,
    risk_tier: str,
    estimated_clv: float,
    shap_explanation: dict[str, Any],
) -> list[dict[str, Any]]:
    """
    Generates tailored, SHAP-driver-aware retention playbooks with quantified impact estimates.
    """
    if risk_tier == "Low" and churn_probability < 0.25:
        return [
            {
                "external_customer_id": external_customer_id,
                "action_title": "Enroll in Loyalty & Referral Advocacy Program",
                "category": "Loyalty & Expansion",
                "rationale": f"Low churn risk ({churn_probability:.0%}) with healthy ${estimated_clv:,.0f} projected CLV; ideal candidate for upsell or referral incentives.",
                "expected_impact_pct": 8.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.25, 2),
                "priority": "Low",
            }
        ]

    top_drivers = shap_explanation.get("top_drivers", [])
    positive_driver_names = [
        d["feature"].lower() for d in top_drivers if d.get("shap_value", 0) > 0
    ]

    recommendations: list[dict[str, Any]] = []

    # 1. Contract / Billing Lock-in
    contract_val = str(features.get("contract_type", features.get("billing_cycle", ""))).lower()
    if any("contract" in f or "billing" in f for f in positive_driver_names) or "month" in contract_val:
        recommendations.append(
            {
                "external_customer_id": external_customer_id,
                "action_title": "Offer 15% Annual Plan Upgrade Incentive",
                "category": "Contract & Pricing",
                "rationale": "Flexible month-to-month billing is a primary churn driver. Migrating to an annual commitment locks in retention while preserving margin.",
                "expected_impact_pct": 24.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.30, 2),
                "priority": "Critical" if risk_tier in ("Critical", "High") else "Medium",
            }
        )

    # 2. Support Friction / Ticket Spike
    tickets = float(features.get("support_tickets_90d") or features.get("support_tickets_30d") or 0)
    if any("ticket" in f or "support" in f or "nps" in f for f in positive_driver_names) or tickets >= 2:
        recommendations.append(
            {
                "external_customer_id": external_customer_id,
                "action_title": "Trigger Executive Support Escalation & Root-Cause Review",
                "category": "Customer Success",
                "rationale": f"Elevated support friction ({int(tickets)} recent tickets / SHAP risk driver). Proactive CSM outreach resolves dissatisfaction before cancellation.",
                "expected_impact_pct": 22.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.28, 2),
                "priority": "Critical" if risk_tier == "Critical" else "High",
            }
        )

    # 3. Price Sensitivity / High Monthly Charges
    if any("charge" in f or "mrr" in f or "payment" in f for f in positive_driver_names):
        recommendations.append(
            {
                "external_customer_id": external_customer_id,
                "action_title": "Deploy Targeted Loyalty Credit & Auto-Pay Migration",
                "category": "Billing Optimization",
                "rationale": "Pricing sensitivity and payment friction surfaced in SHAP drivers. Provide a 2-month loyalty credit paired with automated card/ACH billing.",
                "expected_impact_pct": 18.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.22, 2),
                "priority": "High",
            }
        )

    # 4. Product Adoption / Tenure Onboarding
    if any("tenure" in f or "adoption" in f or "usage" in f or "login" in f or "security" in f for f in positive_driver_names):
        recommendations.append(
            {
                "external_customer_id": external_customer_id,
                "action_title": "Launch 1-on-1 Value Realization & Feature Adoption Sprint",
                "category": "Product Engagement",
                "rationale": "Low tenure or under-utilized stickiness features identified by explainability model. Guided onboarding accelerates time-to-value.",
                "expected_impact_pct": 19.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.24, 2),
                "priority": "High" if risk_tier in ("Critical", "High") else "Medium",
            }
        )

    if not recommendations:
        recommendations.append(
            {
                "external_customer_id": external_customer_id,
                "action_title": "Assign Proactive Account Health Check-In",
                "category": "Account Management",
                "rationale": f"Customer sits in {risk_tier} risk tier ({churn_probability:.0%} churn probability) with ${estimated_clv:,.0f} CLV.",
                "expected_impact_pct": 15.0,
                "estimated_saved_revenue": round(estimated_clv * churn_probability * 0.20, 2),
                "priority": risk_tier if risk_tier in ("Critical", "High") else "Medium",
            }
        )

    return recommendations[:3]
