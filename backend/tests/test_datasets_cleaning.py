import io
import pandas as pd


def test_csv_upload_profile_and_clean(client, auth_headers):
    csv_text = (
        "customer_id,tenure_months,monthly_charges,contract_type,churn\n"
        "C-1,12,75.5,Month-to-month,Yes\n"
        "C-1,12,75.5,Month-to-month,Yes\n"
        "C-2,48,,Two year,No\n"
        "C-3,6,92.0,,1\n"
        "C-4,30,50.0,One year,0\n"
        "C-5,15,65.0,Month-to-month,No\n"
    )
    res = client.post(
        "/api/datasets/upload",
        headers=auth_headers,
        files={"file": ("test_customers.csv", csv_text.encode("utf-8"), "text/csv")},
        data={"name": "CSV Test Cohort"},
    )
    assert res.status_code == 201, res.text
    ds = res.json()
    assert ds["source_type"] == "uploaded"
    assert ds["row_count"] == 6
    assert ds["target_column"] == "churn"
    assert ds["id_column"] == "customer_id"
    assert ds["profile_json"]["duplicate_rows"] == 1
    assert ds["profile_json"]["total_missing_cells"] == 2

    # Raw preview with missing numeric/categorical cells must serialize cleanly without 500 NaN error
    raw_prev = client.get(f"/api/datasets/{ds['id']}/preview?limit=10&cleaned=false", headers=auth_headers)
    assert raw_prev.status_code == 200, raw_prev.text
    assert raw_prev.json()["rows"][2]["monthly_charges"] is None

    # Clean dataset
    clean_res = client.post(
        f"/api/datasets/{ds['id']}/clean",
        headers=auth_headers,
        json={
            "numeric_impute": "median",
            "categorical_impute": "mode",
            "drop_duplicates": True,
            "cap_outliers": True,
        },
    )
    assert clean_res.status_code == 200, clean_res.text
    cleaned = clean_res.json()
    assert cleaned["is_cleaned"] is True
    assert cleaned["row_count"] == 5
    assert cleaned["cleaning_report_json"]["duplicates_removed"] == 1
    assert cleaned["cleaning_report_json"]["total_missing_imputed"] == 2
    assert cleaned["profile_json"]["total_missing_cells"] == 0


def test_excel_upload_and_validation(client, auth_headers):
    df = pd.DataFrame(
        {
            "account_id": ["A-1", "A-2", "A-3", "A-4"],
            "tenure_months": [4, 24, 36, 2],
            "mrr": [199.0, 499.0, 899.0, 99.0],
            "plan": ["Starter", "Growth", "Enterprise", "Starter"],
            "churn": [1, 0, 0, 1],
        }
    )
    buf = io.BytesIO()
    df.to_excel(buf, index=False, engine="openpyxl")
    buf.seek(0)

    res = client.post(
        "/api/datasets/upload",
        headers=auth_headers,
        files={
            "file": (
                "accounts.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 201, res.text
    ds = res.json()
    assert ds["id_column"] == "account_id"
    assert ds["row_count"] == 4

    preview = client.get(f"/api/datasets/{ds['id']}/preview?limit=10", headers=auth_headers)
    assert preview.status_code == 200
    assert preview.json()["is_sample_data"] is False
    assert len(preview.json()["rows"]) == 4

    # Unsupported file extension returns 400
    bad = client.post(
        "/api/datasets/upload",
        headers=auth_headers,
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert bad.status_code == 400
