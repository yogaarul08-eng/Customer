"""Generate realistic Telco & B2B SaaS churn sample datasets for Customer360 AI."""
from pathlib import Path
import numpy as np
import pandas as pd


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def generate_telco_sample(output_path: Path, n_rows: int = 800, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)

    tenure = rng.integers(1, 73, size=n_rows)
    contract_type = rng.choice(
        ["Month-to-month", "One year", "Two year"],
        size=n_rows,
        p=[0.54, 0.24, 0.22],
    )
    internet_service = rng.choice(
        ["Fiber optic", "DSL", "None"],
        size=n_rows,
        p=[0.46, 0.34, 0.20],
    )
    payment_method = rng.choice(
        ["Electronic check", "Mailed check", "Bank transfer", "Credit card"],
        size=n_rows,
        p=[0.35, 0.20, 0.23, 0.22],
    )
    tech_support = np.where(
        internet_service == "None",
        "No",
        rng.choice(["Yes", "No"], size=n_rows, p=[0.36, 0.64]),
    )
    online_security = np.where(
        internet_service == "None",
        "No",
        rng.choice(["Yes", "No"], size=n_rows, p=[0.38, 0.62]),
    )
    paperless_billing = rng.choice(["Yes", "No"], size=n_rows, p=[0.60, 0.40])

    base_charge = np.where(
        internet_service == "Fiber optic",
        82.0,
        np.where(internet_service == "DSL", 54.0, 24.0),
    )
    monthly_charges = np.round(
        np.clip(
            base_charge
            + np.where(tech_support == "Yes", 8.0, 0.0)
            + np.where(online_security == "Yes", 6.0, 0.0)
            + rng.normal(0, 9.5, size=n_rows),
            19.0,
            125.0,
        ),
        2,
    )
    total_charges = np.round(monthly_charges * tenure * rng.uniform(0.92, 1.05, size=n_rows), 2)
    support_tickets = rng.poisson(
        lam=np.where(contract_type == "Month-to-month", 2.2, 0.9),
        size=n_rows,
    )
    avg_usage_gb = np.round(
        np.clip(
            np.where(internet_service == "Fiber optic", 320, np.where(internet_service == "DSL", 145, 25))
            + rng.normal(0, 55, size=n_rows),
            5,
            650,
        ),
        1,
    )
    nps_score = np.clip(
        np.round(
            7.4
            - 0.45 * support_tickets
            + 0.025 * tenure
            - np.where(contract_type == "Month-to-month", 1.1, 0.0)
            + rng.normal(0, 1.4, size=n_rows)
        ),
        0,
        10,
    ).astype(float)

    # Realistic latent churn logit
    logit = (
        -0.45
        - 0.042 * tenure
        + 0.021 * (monthly_charges - 60.0)
        + np.where(contract_type == "Month-to-month", 1.25, 0.0)
        - np.where(contract_type == "Two year", 1.15, 0.0)
        + np.where(internet_service == "Fiber optic", 0.55, 0.0)
        + np.where(payment_method == "Electronic check", 0.48, 0.0)
        - np.where(tech_support == "Yes", 0.62, 0.0)
        - np.where(online_security == "Yes", 0.42, 0.0)
        + 0.34 * support_tickets
        - 0.22 * (nps_score - 6.0)
        + rng.normal(0, 0.35, size=n_rows)
    )
    prob = _sigmoid(logit)
    churn = (rng.uniform(0, 1, size=n_rows) < prob).astype(int)

    df = pd.DataFrame(
        {
            "customer_id": [f"TEL-{10001 + i}" for i in range(n_rows)],
            "tenure_months": tenure.astype(float),
            "monthly_charges": monthly_charges,
            "total_charges": total_charges,
            "contract_type": contract_type,
            "payment_method": payment_method,
            "internet_service": internet_service,
            "tech_support": tech_support,
            "online_security": online_security,
            "paperless_billing": paperless_billing,
            "support_tickets_90d": support_tickets.astype(float),
            "avg_monthly_usage_gb": avg_usage_gb,
            "nps_score": nps_score,
            "churn": churn,
        }
    )

    # Inject realistic data quality defects (~3% missing values + 8 duplicate rows)
    miss_idx_1 = rng.choice(n_rows, size=24, replace=False)
    miss_idx_2 = rng.choice(n_rows, size=18, replace=False)
    miss_idx_3 = rng.choice(n_rows, size=14, replace=False)
    df.loc[miss_idx_1, "total_charges"] = np.nan
    df.loc[miss_idx_2, "nps_score"] = np.nan
    df.loc[miss_idx_3, "payment_method"] = None
    df = pd.concat([df, df.iloc[:8].copy()], ignore_index=True)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(output_path, index=False)
    return df


def generate_saas_b2b_sample(output_path: Path, n_rows: int = 500, seed: int = 108) -> pd.DataFrame:
    rng = np.random.default_rng(seed)

    plan_tier = rng.choice(["Starter", "Growth", "Enterprise"], size=n_rows, p=[0.42, 0.38, 0.20])
    billing_cycle = np.where(
        plan_tier == "Enterprise",
        rng.choice(["Annual", "Monthly"], size=n_rows, p=[0.82, 0.18]),
        rng.choice(["Annual", "Monthly"], size=n_rows, p=[0.35, 0.65]),
    )
    tenure_months = rng.integers(1, 49, size=n_rows).astype(float)
    seats_purchased = np.where(
        plan_tier == "Enterprise",
        rng.integers(25, 160, size=n_rows),
        np.where(plan_tier == "Growth", rng.integers(8, 35, size=n_rows), rng.integers(1, 10, size=n_rows)),
    )
    seat_price = np.where(plan_tier == "Enterprise", 48.0, np.where(plan_tier == "Growth", 34.0, 22.0))
    mrr = np.round(seats_purchased * seat_price * rng.uniform(0.9, 1.12, size=n_rows), 2)
    active_seats_pct = np.round(np.clip(rng.normal(68, 21, size=n_rows), 10, 100), 1)
    login_days_30d = np.clip(np.round(active_seats_pct * 0.26 + rng.normal(0, 4, size=n_rows)), 0, 30)
    feature_adoption_score = np.round(np.clip(active_seats_pct * 0.78 + rng.normal(12, 12, size=n_rows), 5, 100), 1)
    support_tickets_30d = rng.poisson(lam=np.where(active_seats_pct < 45, 3.1, 1.1), size=n_rows).astype(float)
    csm_assigned = np.where(plan_tier == "Enterprise", "Yes", rng.choice(["Yes", "No"], size=n_rows, p=[0.35, 0.65]))

    logit = (
        0.35
        - 0.048 * tenure_months
        - 0.036 * (active_seats_pct - 60.0)
        - 0.030 * (feature_adoption_score - 55.0)
        + np.where(billing_cycle == "Monthly", 1.10, -0.75)
        + 0.32 * support_tickets_30d
        - np.where(csm_assigned == "Yes", 0.58, 0.0)
        + rng.normal(0, 0.35, size=n_rows)
    )
    churn = (rng.uniform(0, 1, size=n_rows) < _sigmoid(logit)).astype(int)

    df = pd.DataFrame(
        {
            "account_id": [f"SAAS-{5001 + i}" for i in range(n_rows)],
            "tenure_months": tenure_months,
            "monthly_charges": mrr,
            "seats_purchased": seats_purchased.astype(float),
            "active_seats_pct": active_seats_pct,
            "plan_tier": plan_tier,
            "contract_type": billing_cycle,
            "login_days_30d": login_days_30d,
            "feature_adoption_score": feature_adoption_score,
            "support_tickets_30d": support_tickets_30d,
            "csm_assigned": csm_assigned,
            "churn": churn,
        }
    )

    miss_a = rng.choice(n_rows, size=14, replace=False)
    miss_b = rng.choice(n_rows, size=10, replace=False)
    df.loc[miss_a, "feature_adoption_score"] = np.nan
    df.loc[miss_b, "csm_assigned"] = None
    df = pd.concat([df, df.iloc[:5].copy()], ignore_index=True)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_excel(output_path, index=False, engine="openpyxl")
    return df


if __name__ == "__main__":
    base = Path(__file__).resolve().parent
    telco_df = generate_telco_sample(base / "telco_churn_sample.csv")
    saas_df = generate_saas_b2b_sample(base / "saas_b2b_churn_sample.xlsx")
    print(f"Generated telco_churn_sample.csv: {telco_df.shape}, churn_rate={telco_df['churn'].mean():.3f}")
    print(f"Generated saas_b2b_churn_sample.xlsx: {saas_df.shape}, churn_rate={saas_df['churn'].mean():.3f}")
