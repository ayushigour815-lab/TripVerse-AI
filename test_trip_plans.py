import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from unittest.mock import Mock, patch

import app as tripverse
from ai_provider import AIProviderError


class TripPlanTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_database = tripverse.DATABASE
        cls.temporary_directory = tempfile.TemporaryDirectory()
        tripverse.DATABASE = os.path.join(cls.temporary_directory.name, "test.db")
        tripverse.app.config["TESTING"] = True
        tripverse.init_db()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Test Traveller", "trip-tests@example.invalid", "not-a-login-password"),
            )
            cls.user_id = cursor.lastrowid
            db.commit()

    @classmethod
    def tearDownClass(cls):
        tripverse.DATABASE = cls.original_database
        cls.temporary_directory.cleanup()

    def setUp(self):
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            db.execute("DELETE FROM trip_itineraries")
            db.commit()
        self.client = tripverse.app.test_client()
        with self.client.session_transaction() as session:
            session["user_id"] = self.user_id

    def payload(self, **overrides):
        payload = {
            "destination": "Jaipur",
            "starting_city": "Bhopal",
            "travel_date": (date.today() + timedelta(days=14)).isoformat(),
            "days": 5,
            "budget_inr": 100000,
            "travellers": 2,
            "travel_style": "comfort",
            "interests": ["history", "food"],
        }
        payload.update(overrides)
        return payload

    def request_plan(self, payload=None):
        return self.client.post(
            "/api/trip-plans",
            json=payload or self.payload(),
        )

    def test_local_engine_needs_no_api_key_and_saves_itinerary(self):
        with patch.dict(
            os.environ,
            {"AI_PROVIDER": "local", "GEMINI_API_KEY": "", "OPENAI_API_KEY": ""},
        ), patch.object(tripverse, "generate_ai_text", side_effect=AssertionError("API call made")):
            response = self.request_plan()

        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["saved"])
        self.assertGreater(body["itinerary"]["id"], 0)
        self.assertEqual(len(body["itinerary"]["days"]), 5)
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM trip_itineraries").fetchone()[0], 1)

    def test_dashboard_renders_tripmind_form_and_estimate_disclaimer(self):
        response = self.client.get("/dashboard")
        page = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIn('id="tripPlannerForm"', page)
        self.assertIn('id="tripPlanDays"', page)
        self.assertIn("approximate planning estimates", page)

    def test_known_destination_has_nonrepeating_sights_and_cost_breakdown(self):
        with patch.dict(os.environ, {"AI_PROVIDER": "local"}):
            itinerary = self.request_plan().get_json()["itinerary"]

        attractions = [
            attraction
            for day in itinerary["days"]
            for attraction in day["suggested_attractions"]
        ]
        self.assertEqual(len(attractions), len(set(attractions)))
        self.assertEqual(
            sum(day["estimated_expenses_inr"] for day in itinerary["days"]),
            itinerary["total_estimated_cost_inr"],
        )
        self.assertLessEqual(itinerary["total_estimated_cost_inr"], 100000)
        self.assertTrue(any("stay" in tip and "transport" in tip for tip in itinerary["travel_tips"]))

    def test_unknown_destination_and_duration_use_generic_recommendations(self):
        with patch.dict(os.environ, {"AI_PROVIDER": "local"}):
            response = self.request_plan(self.payload(destination="Somewhere New", days=2))

        self.assertEqual(response.status_code, 200)
        itinerary = response.get_json()["itinerary"]
        self.assertEqual(len(itinerary["days"]), 2)
        self.assertIn("local", itinerary["days"][0]["suggested_attractions"][0].lower())

    def test_budget_and_traveller_count_change_estimates(self):
        with patch.dict(os.environ, {"AI_PROVIDER": "local"}):
            one_traveller = self.request_plan(
                self.payload(travellers=1, budget_inr=500000)
            ).get_json()["itinerary"]["total_estimated_cost_inr"]
            four_travellers = self.request_plan(
                self.payload(travellers=4, budget_inr=500000)
            ).get_json()["itinerary"]["total_estimated_cost_inr"]
            constrained = self.request_plan(
                self.payload(travellers=4, budget_inr=15000)
            ).get_json()["itinerary"]["total_estimated_cost_inr"]

        self.assertGreater(four_travellers, one_traveller)
        self.assertEqual(constrained, 15000)

    def test_gemini_success_is_used_when_selected(self):
        days = [
            {
                "day": day,
                "title": "Gemini day {}".format(day),
                "activities": ["Visit a local landmark"],
                "suggested_attractions": ["A distinct local site {}".format(day)],
                "food_recommendations": ["Regional meal {}".format(day)],
                "estimated_expenses_inr": 1200,
            }
            for day in range(1, 3)
        ]
        gemini_response = json.dumps({
            "days": days,
            "total_estimated_cost_inr": 2400,
            "travel_tips": ["Check current opening hours."],
        })
        with patch.dict(os.environ, {"AI_PROVIDER": "gemini"}), patch.object(
            tripverse, "generate_ai_text", return_value=gemini_response
        ) as generate:
            response = self.request_plan(self.payload(days=2))

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["saved"])
        generate.assert_called_once()

    def test_missing_key_and_provider_error_fall_back_locally(self):
        with patch.dict(
            os.environ,
            {"AI_PROVIDER": "gemini", "GEMINI_API_KEY": "", "OPENAI_API_KEY": ""},
        ):
            missing_key_response = self.request_plan()
        self.assertEqual(missing_key_response.status_code, 200)
        self.assertTrue(missing_key_response.get_json()["saved"])

        with patch.dict(os.environ, {"AI_PROVIDER": "gemini"}), patch.object(
            tripverse,
            "generate_ai_text",
            side_effect=AIProviderError("simulated provider outage"),
        ):
            provider_error_response = self.request_plan()
        self.assertEqual(provider_error_response.status_code, 200)
        self.assertEqual(len(provider_error_response.get_json()["itinerary"]["days"]), 5)

    def test_malformed_provider_json_falls_back_locally(self):
        with patch.dict(os.environ, {"AI_PROVIDER": "gemini"}), patch.object(
            tripverse, "generate_ai_text", return_value="{invalid json"
        ):
            response = self.request_plan()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.get_json()["itinerary"]["days"]), 5)

    def test_repeat_generation_survives_new_client(self):
        with patch.dict(os.environ, {"AI_PROVIDER": "local"}):
            first = self.request_plan()
            second_client = tripverse.app.test_client()
            with second_client.session_transaction() as session:
                session["user_id"] = self.user_id
            second = second_client.post("/api/trip-plans", json=self.payload())

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM trip_itineraries").fetchone()[0], 2)

    def test_database_failure_rolls_back_and_preserves_generated_itinerary(self):
        broken_database = Mock()
        broken_database.execute.side_effect = sqlite3.OperationalError("simulated disk error")
        with patch.dict(os.environ, {"AI_PROVIDER": "local"}), patch.object(
            tripverse, "get_db", return_value=broken_database
        ):
            response = self.request_plan()

        self.assertEqual(response.status_code, 500)
        body = response.get_json()
        self.assertFalse(body["saved"])
        self.assertEqual(len(body["itinerary"]["days"]), 5)
        broken_database.rollback.assert_called_once()


if __name__ == "__main__":
    unittest.main()
