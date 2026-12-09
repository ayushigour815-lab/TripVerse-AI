import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from unittest.mock import patch

from ai_provider import AIConfigurationError
import app as tripverse


class DashboardIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_database = tripverse.DATABASE
        cls.temporary_directory = tempfile.TemporaryDirectory()
        tripverse.DATABASE = os.path.join(cls.temporary_directory.name, "dashboard-test.db")
        tripverse.app.config["TESTING"] = True
        tripverse.init_db()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Dashboard Test", "dashboard@example.invalid", "unused"),
            )
            cls.user_id = cursor.lastrowid
            db.commit()

    @classmethod
    def tearDownClass(cls):
        tripverse.DATABASE = cls.original_database
        cls.temporary_directory.cleanup()

    def setUp(self):
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            db.execute("DELETE FROM smart_budget_expenses WHERE user_id = ?", (self.user_id,))
            db.execute("DELETE FROM smart_budget_plans WHERE user_id = ?", (self.user_id,))
            db.execute("DELETE FROM favorite_destinations WHERE user_id = ?", (self.user_id,))
            db.commit()
        self.client = tripverse.app.test_client()
        with self.client.session_transaction() as session:
            session["user_id"] = self.user_id

    @property
    def user_id(self):
        return type(self).user_id

    def trip_payload(self, **overrides):
        payload = {
            "destination": "Jaipur",
            "starting_city": "Bhopal",
            "days": 3,
            "travellers": 2,
            "budget_inr": 50000,
            "travel_style": "comfort",
            "start_date": (date.today() + timedelta(days=14)).isoformat(),
            "travel_notes": "Visit at a relaxed pace.",
        }
        payload.update(overrides)
        return payload

    def expense_payload(self, **overrides):
        payload = {
            "category": "transportation",
            "amount_inr": 750,
            "expense_date": date.today().isoformat(),
            "description": "Airport transfer",
        }
        payload.update(overrides)
        return payload

    def test_my_trips_create_read_update_delete_and_cascade_expenses(self):
        create = self.client.post("/api/journey/trips", json=self.trip_payload())
        self.assertEqual(create.status_code, 201)
        trip = create.get_json()["trip"]
        trip_id = trip["id"]
        self.assertEqual(trip["destination"], "Jaipur")

        expense = self.client.post(
            "/api/smart-budget/expenses",
            json=self.expense_payload(plan_id=trip_id),
        )
        self.assertEqual(expense.status_code, 201)

        listing = self.client.get("/api/journey/trips")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.get_json()["trips"][0]["id"], trip_id)
        self.assertEqual(listing.get_json()["trips"][0]["actual_total_inr"], 750)

        updated_payload = self.trip_payload(destination="Udaipur", travel_notes="Updated note.")
        update = self.client.put(
            "/api/journey/trips/{}".format(trip_id),
            json=updated_payload,
        )
        self.assertEqual(update.status_code, 200)
        self.assertEqual(update.get_json()["trip"]["destination"], "Udaipur")

        delete = self.client.delete("/api/journey/trips/{}".format(trip_id))
        self.assertEqual(delete.status_code, 200)
        self.assertTrue(delete.get_json()["deleted"])
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            self.assertEqual(
                db.execute(
                    "SELECT COUNT(*) FROM smart_budget_plans WHERE id = ?",
                    (trip_id,),
                ).fetchone()[0],
                0,
            )
            self.assertEqual(
                db.execute(
                    "SELECT COUNT(*) FROM smart_budget_expenses WHERE plan_id = ?",
                    (trip_id,),
                ).fetchone()[0],
                0,
            )

        invalid = self.client.post("/api/journey/trips", json={"destination": ""})
        self.assertEqual(invalid.status_code, 400)

    def test_smart_budget_expense_crud_and_dashboard_actual_analytics(self):
        estimate = self.client.post(
            "/api/smart-budget/estimate",
            json=self.trip_payload(),
        )
        self.assertEqual(estimate.status_code, 200)
        self.assertGreater(estimate.get_json()["estimate"]["total_estimated_cost_inr"], 0)

        saved = self.client.post("/api/smart-budget/plans", json=self.trip_payload())
        self.assertEqual(saved.status_code, 201)
        plan_id = saved.get_json()["plan"]["id"]
        expense_response = self.client.post(
            "/api/smart-budget/expenses",
            json=self.expense_payload(plan_id=plan_id),
        )
        self.assertEqual(expense_response.status_code, 201)
        expense_id = expense_response.get_json()["expense"]["id"]

        plan = self.client.get("/api/smart-budget/plans/{}".format(plan_id)).get_json()["plan"]
        self.assertEqual(plan["actual_total_inr"], 750)
        self.assertEqual(plan["actual_by_category"]["transportation"], 750)

        update = self.client.put(
            "/api/smart-budget/expenses/{}".format(expense_id),
            json=self.expense_payload(category="food", amount_inr=950, description="Dinner"),
        )
        self.assertEqual(update.status_code, 200)
        self.assertEqual(update.get_json()["expense"]["amount_inr"], 950)

        analytics = self.client.get("/api/journey/analytics").get_json()["analytics"]
        self.assertEqual(analytics["trips_planned"], 1)
        self.assertEqual(analytics["total_actual_spending_inr"], 950)
        self.assertEqual(
            analytics["total_estimated_spending_inr"],
            saved.get_json()["plan"]["estimate"]["total_estimated_cost_inr"],
        )

        delete = self.client.delete("/api/smart-budget/expenses/{}".format(expense_id))
        self.assertEqual(delete.status_code, 200)
        refreshed_plan = self.client.get(
            "/api/smart-budget/plans/{}".format(plan_id)
        ).get_json()["plan"]
        self.assertEqual(refreshed_plan["actual_total_inr"], 0)
        self.assertEqual(
            self.client.get("/api/journey/analytics").get_json()["analytics"][
                "total_actual_spending_inr"
            ],
            0,
        )

    def test_profile_update_destination_search_and_favorite_deduplication(self):
        profile = self.client.get("/api/journey/profile")
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(profile.get_json()["profile"]["email"], "dashboard@example.invalid")

        profile_update = {
            "name": "Updated Traveller",
            "email": "updated@example.invalid",
            "favorite_categories": ["mountains", "historical"],
            "preferred_travel_style": "luxury",
            "preferred_budget_min_inr": 10000,
            "preferred_budget_max_inr": 80000,
        }
        updated = self.client.put("/api/journey/profile", json=profile_update)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["profile"]["name"], "Updated Traveller")

        with patch(
            "app.search_openstreetmap",
            return_value=[{
                "place_id": "osm:node:12",
                "name": "Jaipur",
                "location": "Jaipur, Rajasthan, India",
                "category": "search",
                "lat": 26.9124,
                "lon": 75.7873,
                "image_url": "",
                "description": "",
            }],
        ) as search:
            search_response = self.client.get("/api/destinations/search?q=Jaipur")
        self.assertEqual(search_response.status_code, 200)
        self.assertEqual(search_response.get_json()["results"][0]["name"], "Jaipur")
        search.assert_called_once_with("Jaipur")
        self.assertEqual(
            self.client.get("/api/destinations/search?q=x").status_code,
            400,
        )

        destination = {
            "place_id": "curated:pachmarhi",
            "name": "Pachmarhi",
            "location": "Pachmarhi, Madhya Pradesh, India",
            "category": "mountains",
            "lat": 22.4673,
            "lon": 78.4339,
            "image_url": "",
            "description": "A saved destination.",
        }
        first_save = self.client.post(
            "/api/destinations/favorites",
            json={"destination": destination},
        )
        second_save = self.client.post(
            "/api/destinations/favorites",
            json={"destination": destination},
        )
        self.assertEqual(first_save.status_code, 201)
        self.assertEqual(second_save.status_code, 200)
        self.assertEqual(len(self.client.get("/api/destinations/favorites").get_json()["favorites"]), 1)
        self.assertEqual(
            self.client.delete(
                "/api/destinations/favorites/curated:pachmarhi"
            ).status_code,
            200,
        )

    def test_smart_budget_advice_success_and_provider_error(self):
        saved = self.client.post("/api/smart-budget/plans", json=self.trip_payload())
        self.assertEqual(saved.status_code, 201)
        plan_id = saved.get_json()["plan"]["id"]
        advice = ["Plan meals ahead.", "Track local transport.", "Keep a small reserve."]

        with patch("app.generate_ai_text", return_value=json.dumps({"advice": advice})):
            response = self.client.post("/api/smart-budget/advice", json={"plan_id": plan_id})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["advice"], advice)

        with patch(
            "app.generate_ai_text",
            side_effect=AIConfigurationError("missing provider key"),
        ):
            unavailable = self.client.post(
                "/api/smart-budget/advice",
                json={"plan_id": plan_id},
            )
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("not configured", unavailable.get_json()["error"])

    def test_signup_login_logout_and_duplicate_account_validation(self):
        client = tripverse.app.test_client()
        email = "auth-flow@example.invalid"
        signup = client.post(
            "/auth/signup",
            data={
                "name": "Auth Flow",
                "email": email,
                "password": "TravelPassword123!",
                "confirm_password": "TravelPassword123!",
            },
        )
        self.assertEqual(signup.status_code, 302)
        self.assertEqual(signup.headers["Location"], "/dashboard")
        self.assertEqual(client.get("/dashboard").status_code, 200)

        logout = client.post("/logout")
        self.assertEqual(logout.status_code, 302)
        self.assertEqual(client.get("/dashboard").headers["Location"], "/auth/login")

        login = client.post(
            "/auth/login",
            data={"email": email, "password": "TravelPassword123!"},
        )
        self.assertEqual(login.status_code, 302)
        self.assertEqual(login.headers["Location"], "/dashboard")

        duplicate_client = tripverse.app.test_client()
        duplicate = duplicate_client.post(
            "/auth/signup",
            data={
                "name": "Another Traveller",
                "email": email,
                "password": "TravelPassword123!",
                "confirm_password": "TravelPassword123!",
            },
        )
        self.assertEqual(duplicate.status_code, 200)
        self.assertIn(b"already registered", duplicate.data)
        invalid = duplicate_client.post(
            "/auth/signup",
            data={
                "name": "Invalid",
                "email": "not-an-email",
                "password": "short",
                "confirm_password": "short",
            },
        )
        self.assertEqual(invalid.status_code, 200)
        self.assertIn(b"valid email", invalid.data)

        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            db.execute("DELETE FROM users WHERE email = ?", (email,))
            db.commit()

    def test_dashboard_exposes_dynamic_spending_kpi_and_refresh_wiring(self):
        page = self.client.get("/dashboard").get_data(as_text=True)
        self.assertIn('id="journeyActualSpend"', page)
        self.assertIn('action="/api/destinations/search"', page)

        root = os.path.dirname(os.path.dirname(__file__))
        with open(os.path.join(root, "static", "main.js"), encoding="utf-8") as script:
            javascript = script.read()
        with open(os.path.join(root, "static", "style.css"), encoding="utf-8") as stylesheet:
            css = stylesheet.read()
        self.assertIn("analytics.total_actual_spending_inr", javascript)
        self.assertIn("refreshJourneySummary()", javascript)
        self.assertIn("grid-template-columns: repeat(6, minmax(0, 1fr))", css)
        self.assertIn("grid-template-columns: repeat(2, minmax(0, 1fr))", css)

    def test_api_request_size_limit_returns_json_and_security_headers(self):
        response = self.client.post(
            "/api/smart-budget/estimate",
            data=b" " * (tripverse.app.config["MAX_CONTENT_LENGTH"] + 1),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 413)
        self.assertIn("Request body is too large", response.get_json()["error"])

        page = self.client.get("/")
        self.assertEqual(page.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(page.headers["X-Frame-Options"], "SAMEORIGIN")
        self.assertEqual(
            page.headers["Referrer-Policy"],
            "strict-origin-when-cross-origin",
        )
        self.assertIn("geolocation=(self)", page.headers["Permissions-Policy"])
        self.assertNotIn("Strict-Transport-Security", page.headers)

        original_secure_cookie = tripverse.app.config["SESSION_COOKIE_SECURE"]
        try:
            tripverse.app.config["SESSION_COOKIE_SECURE"] = True
            secure_page = self.client.get("/")
            self.assertEqual(
                secure_page.headers["Strict-Transport-Security"],
                "max-age=31536000",
            )
        finally:
            tripverse.app.config["SESSION_COOKIE_SECURE"] = original_secure_cookie

    def test_homepage_destination_images_are_deferred(self):
        page = self.client.get("/").get_data(as_text=True)
        self.assertEqual(page.count('loading="lazy" decoding="async"'), 3)

    def test_favorite_image_url_rejects_untrusted_hostname_and_non_string(self):
        destination = {
            "place_id": "curated:pachmarhi",
            "name": "Pachmarhi",
            "location": "Pachmarhi, Madhya Pradesh, India",
            "category": "mountains",
            "lat": 22.4673,
            "lon": 78.4339,
            "image_url": "https://images.unsplash.com.evil.example/track.jpg",
        }
        validated, errors = tripverse.validate_favorite_destination(destination)
        self.assertFalse(errors)
        self.assertEqual(validated["image_url"], "")

        destination["image_url"] = 42
        validated, errors = tripverse.validate_favorite_destination(destination)
        self.assertFalse(errors)
        self.assertEqual(validated["image_url"], "")


if __name__ == "__main__":
    unittest.main()
