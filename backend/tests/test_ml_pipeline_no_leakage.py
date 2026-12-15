def test_multi_model_training_and_anti_leakage(client, auth_headers):
    # Load Telco sample dataset
    ds_res = client.post(
        "/api/datasets/load-sample",
        headers=auth_headers,
        json={"sample_key": "telco"},
    )
    assert ds_res.status_code == 201, ds_res.text
    ds = ds_res.json()
    assert ds["source_type"] == "sample"

    # Clean dataset first
    clean_res = client.post(
        f"/api/datasets/{ds['id']}/clean",
        headers=auth_headers,
        json={"numeric_impute": "median", "categorical_impute": "mode", "drop_duplicates": True, "cap_outliers": True},
    )
    assert clean_res.status_code == 200

    # Train all 4 classification models
    train_res = client.post(
        f"/api/ml/datasets/{ds['id']}/train",
        headers=auth_headers,
        json={"calibration_method": "sigmoid", "test_size": 0.2},
    )
    assert train_res.status_code == 200, train_res.text
    models = train_res.json()
    assert len(models) == 4
    model_names = {m["model_name"] for m in models}
    assert model_names == {"logistic_regression", "random_forest", "gradient_boosting", "xgboost"}

    best_models = [m for m in models if m["is_best"]]
    assert len(best_models) == 1

    for m in models:
        metrics = m["metrics_json"]
        assert m["is_calibrated"] is True
        assert "customer_id" not in m["feature_names_json"]
        assert "churn" not in m["feature_names_json"]
        assert 0.55 <= metrics["roc_auc"] <= 0.99
        assert 0.0 <= metrics["brier_score"] <= 0.35
        assert len(metrics["confusion_matrix"]) == 2
        assert len(metrics["roc_curve"]["fpr"]) >= 2
        assert len(metrics["calibration_curve"]["prob_pred"]) >= 2
        assert metrics["leakage_checks"]["split_before_preprocessing"] is True
        assert metrics["leakage_checks"]["calibrated_on_train_only"] is True
        assert len(m["global_shap_json"]) > 0
