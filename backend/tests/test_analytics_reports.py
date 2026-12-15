def test_analytics_drift_and_reports(client, auth_headers):
    # Upload real custom CSV dataset (source_type='uploaded')
    rows = ["customer_id,tenure_months,monthly_charges,contract_type,support_tickets_90d,churn"]
    for i in range(60):
        churn = 1 if (i % 3 == 0) else 0
        tenure = 3 + (i % 8) if churn else 24 + (i % 36)
        charges = 95.0 if churn else 52.0
        contract = "Month-to-month" if churn else "Two year"
        tickets = 4 if churn else 0
        rows.append(f"LIVE-{i+1},{tenure},{charges},{contract},{tickets},{churn}")

    csv_bytes = "\n".join(rows).encode("utf-8")
    up_res = client.post(
        "/api/datasets/upload",
        headers=auth_headers,
        files={"file": ("live_accounts.csv", csv_bytes, "text/csv")},
        data={"name": "Production Live Accounts"},
    )
    assert up_res.status_code == 201, up_res.text
    ds_id = up_res.json()["id"]

    # Before training/predicting, dashboard reflects real state with no fake predictions
    dash_before = client.get(f"/api/analytics/datasets/{ds_id}/dashboard", headers=auth_headers)
    assert dash_before.status_code == 200
    db0 = dash_before.json()
    assert db0["is_sample_data"] is False
    assert db0["source_type"] == "uploaded"
    assert db0["model_status"]["has_trained_models"] is False
    assert db0["prediction_summary"]["has_predictions"] is False
    assert db0["prediction_summary"]["total_scored"] == 0

    # Train & Batch Score
    train_res = client.post(
        f"/api/ml/datasets/{ds_id}/train",
        headers=auth_headers,
        json={"model_names": ["logistic_regression", "random_forest"]},
    )
    assert train_res.status_code == 200, train_res.text

    batch_res = client.post(
        f"/api/predictions/datasets/{ds_id}/batch",
        headers=auth_headers,
        json={},
    )
    assert batch_res.status_code == 200, batch_res.text

    dash_after = client.get(f"/api/analytics/datasets/{ds_id}/dashboard", headers=auth_headers)
    assert dash_after.status_code == 200
    db1 = dash_after.json()
    assert db1["model_status"]["has_trained_models"] is True
    assert db1["prediction_summary"]["has_predictions"] is True
    assert db1["prediction_summary"]["total_scored"] == 60
    assert len(db1["tenure_cohorts"]) >= 3

    # Drift monitoring
    drift_res = client.get(f"/api/ml/datasets/{ds_id}/drift", headers=auth_headers)
    assert drift_res.status_code == 200
    assert drift_res.json()["overall_status"] in ("Healthy / Stable", "Moderate Shift", "Significant Drift")

    # Executive Report & CSV Export
    rep_res = client.get(f"/api/reports/datasets/{ds_id}/summary", headers=auth_headers)
    assert rep_res.status_code == 200
    assert len(rep_res.json()["model_leaderboard"]) == 2

    csv_res = client.get(f"/api/reports/datasets/{ds_id}/export-csv", headers=auth_headers)
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "LIVE_UPLOADED" in csv_res.text
