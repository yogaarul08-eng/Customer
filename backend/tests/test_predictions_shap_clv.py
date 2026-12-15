def test_batch_single_predictions_segmentation_shap_clv_retention(client, auth_headers):
    # Load SaaS Excel sample
    ds_res = client.post(
        "/api/datasets/load-sample",
        headers=auth_headers,
        json={"sample_key": "saas"},
    )
    assert ds_res.status_code == 201, ds_res.text
    ds_id = ds_res.json()["id"]

    # Train 2 fast models for prediction test
    train_res = client.post(
        f"/api/ml/datasets/{ds_id}/train",
        headers=auth_headers,
        json={"model_names": ["logistic_regression", "xgboost"], "calibration_method": "sigmoid"},
    )
    assert train_res.status_code == 200, train_res.text

    # Run Segmentation
    seg_res = client.post(
        f"/api/ml/datasets/{ds_id}/segment",
        headers=auth_headers,
        json={},
    )
    assert seg_res.status_code == 200, seg_res.text
    seg = seg_res.json()
    assert seg["n_clusters"] >= 3
    assert len(seg["profiles"]) == seg["n_clusters"]
    assert len(seg["scatter_points"]) > 100

    # Run Batch Predictions
    batch_res = client.post(
        f"/api/predictions/datasets/{ds_id}/batch",
        headers=auth_headers,
        json={},
    )
    assert batch_res.status_code == 200, batch_res.text
    batch = batch_res.json()
    assert batch["is_sample_data"] is True
    assert batch["scored_count"] >= 500
    assert batch["total_estimated_clv"] > 0
    assert batch["total_revenue_at_risk"] > 0
    assert batch["retention_actions_generated"] >= 500

    # List Predictions filtered by High or Critical
    list_res = client.get(f"/api/predictions/datasets/{ds_id}?limit=10", headers=auth_headers)
    assert list_res.status_code == 200
    items = list_res.json()["items"]
    assert len(items) == 10
    first_pred = items[0]
    assert len(first_pred["shap_explanation"]["top_drivers"]) > 0
    assert first_pred["estimated_clv"] > 0

    # Single Real-time Prediction
    single_res = client.post(
        "/api/predictions/single",
        headers=auth_headers,
        json={
            "dataset_id": ds_id,
            "external_customer_id": "SAAS-SIM-999",
            "features": {
                "tenure_months": 2,
                "monthly_charges": 450.0,
                "seats_purchased": 10,
                "active_seats_pct": 22.0,
                "plan_tier": "Growth",
                "contract_type": "Monthly",
                "login_days_30d": 3,
                "feature_adoption_score": 18.0,
                "support_tickets_30d": 5,
                "csm_assigned": "No",
            },
            "save_record": True,
        },
    )
    assert single_res.status_code == 200, single_res.text
    sp = single_res.json()
    assert sp["external_customer_id"] == "SAAS-SIM-999"
    assert sp["risk_tier"] in ("Critical", "High", "Medium", "Low")
    assert len(sp["retention_actions"]) >= 1

    # Update retention action status
    action_id = sp["retention_actions"][0]["id"]
    upd_res = client.patch(
        f"/api/predictions/retention-actions/{action_id}",
        headers=auth_headers,
        json={"status": "In Progress"},
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["status"] == "In Progress"
