import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch

import app as tripverse
from ai_provider import AIProviderError


class RouteStoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_database = tripverse.DATABASE
        cls.temporary_directory = tempfile.TemporaryDirectory()
        tripverse.DATABASE = os.path.join(cls.temporary_directory.name, "route-story-test.db")
        tripverse.app.config["TESTING"] = True
        tripverse.init_db()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Route Story Test", "route-story@example.invalid", "unused"),
            )
            cls.test_user_id = cursor.lastrowid
            db.commit()

    @classmethod
    def tearDownClass(cls):
        tripverse.DATABASE = cls.original_database
        cls.temporary_directory.cleanup()

    def setUp(self):
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            db.execute("DELETE FROM trip_itineraries WHERE user_id = ?", (self.test_user_id,))
            db.commit()
        self.client = tripverse.app.test_client()
        with self.client.session_transaction() as session:
            session["user_id"] = self.test_user_id

    def itinerary_data(self):
        trip = {
            "starting_city": "Bhopal",
            "destination": "Jaipur",
            "days": 2,
            "travel_date": "2027-01-15",
            "travellers": 2,
            "travel_style": "comfort",
        }
        itinerary = {
            "days": [
                {
                    "day": 1,
                    "title": "A first look at Jaipur",
                    "activities": ["Sunset viewpoint visit"],
                    "suggested_attractions": ["City Palace"],
                    "food_recommendations": ["Dal baati churma"],
                    "estimated_expenses_inr": 1000,
                },
                {
                    "day": 2,
                    "title": "A slower day",
                    "activities": ["Explore a local market"],
                    "suggested_attractions": ["Jantar Mantar"],
                    "food_recommendations": ["Ghewar"],
                    "estimated_expenses_inr": 1000,
                },
            ],
            "total_estimated_cost_inr": 2000,
            "travel_tips": ["Check current opening hours."],
        }
        return trip, itinerary

    def save_itinerary(self, trip=None, itinerary=None, user_id=None):
        default_trip, default_itinerary = self.itinerary_data()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                """
                INSERT INTO trip_itineraries (user_id, trip_data_json, itinerary_json)
                VALUES (?, ?, ?)
                """,
                (
                    user_id or self.test_user_id,
                    json.dumps(trip if trip is not None else default_trip),
                    json.dumps(itinerary if itinerary is not None else default_itinerary),
                ),
            )
            db.commit()
            return cursor.lastrowid

    def valid_story_response(self):
        return {
            "journey_introduction": "A journey begins with the plans you have chosen.",
            "day_wise_narrative": [
                {"day": 1, "narrative": "The first day's plans leave room to explore at your pace."},
                {"day": 2, "narrative": "The next day follows the activities in your saved plan."},
            ],
            "interesting_places_along_route": ["City Palace", "Jantar Mantar"],
            "scenic_experiences": ["Sunset viewpoint visit"],
            "local_food_and_culture": ["Dal baati churma", "Explore a local market", "Ghewar"],
            "suggested_stops": ["City Palace", "Jantar Mantar"],
            "closing_paragraph": "Keep the moments that made the journey yours.",
        }

    def request_story(self, itinerary_id):
        return self.client.post("/api/route-story", json={"itinerary_id": itinerary_id})

    def test_local_story_generates_without_api_and_uses_only_saved_recommendations(self):
        itinerary_id = self.save_itinerary()
        with patch.dict(
            os.environ,
            {"AI_PROVIDER": "local", "GEMINI_API_KEY": "", "OPENAI_API_KEY": ""},
        ), patch.object(
            tripverse,
            "generate_ai_text",
            side_effect=AssertionError("Local story generation called an AI provider"),
        ):
            response = self.request_story(itinerary_id)

        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["used_fallback"])
        self.assertEqual(body["provider"], "local")
        self.assertEqual(len(body["story"]["day_wise_narrative"]), 2)
        self.assertEqual(
            body["story"]["interesting_places_along_route"],
            ["City Palace", "Jantar Mantar"],
        )
        self.assertIn("position on a road route", body["story"]["source_note"])
        self.assertNotIn("Amber Fort", json.dumps(body["story"]))

    def test_gemini_and_openai_success_use_shared_provider_integration(self):
        itinerary_id = self.save_itinerary()
        provider_response = json.dumps(self.valid_story_response())
        for selected_provider in ("gemini", "openai"):
            with self.subTest(provider=selected_provider), patch.dict(
                os.environ, {"AI_PROVIDER": selected_provider}
            ), patch.object(
                tripverse, "generate_ai_text", return_value=provider_response
            ) as generate:
                response = self.request_story(itinerary_id)

            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.get_json()["provider"], selected_provider)
            self.assertFalse(response.get_json()["used_fallback"])
            generate.assert_called_once()
            self.assertIn(
                "never say a place is on, near, or along the route",
                generate.call_args.args[1],
            )

    def test_missing_provider_key_and_provider_failure_fall_back_locally(self):
        itinerary_id = self.save_itinerary()
        with patch.dict(
            os.environ,
            {"AI_PROVIDER": "gemini", "GEMINI_API_KEY": "", "OPENAI_API_KEY": ""},
        ):
            missing_key_response = self.request_story(itinerary_id)

        self.assertEqual(missing_key_response.status_code, 200)
        self.assertTrue(missing_key_response.get_json()["used_fallback"])
        self.assertEqual(missing_key_response.get_json()["provider"], "local")

        with patch.dict(os.environ, {"AI_PROVIDER": "openai"}), patch.object(
            tripverse,
            "generate_ai_text",
            side_effect=AIProviderError("simulated provider outage"),
        ):
            provider_error_response = self.request_story(itinerary_id)
        self.assertEqual(provider_error_response.status_code, 200)
        self.assertTrue(provider_error_response.get_json()["used_fallback"])

    def test_invalid_provider_places_are_rejected_and_fallback_uses_trip_data(self):
        itinerary_id = self.save_itinerary()
        invalid_response = self.valid_story_response()
        invalid_response["interesting_places_along_route"] = ["Invented Palace"]
        with patch.dict(os.environ, {"AI_PROVIDER": "openai"}), patch.object(
            tripverse, "generate_ai_text", return_value=json.dumps(invalid_response)
        ):
            response = self.request_story(itinerary_id)

        self.assertEqual(response.status_code, 200)
        story = response.get_json()["story"]
        self.assertTrue(response.get_json()["used_fallback"])
        self.assertNotIn("Invented Palace", json.dumps(story))
        self.assertEqual(story["suggested_stops"], ["City Palace", "Jantar Mantar"])

    def test_malformed_provider_json_falls_back_to_local_story(self):
        itinerary_id = self.save_itinerary()
        with patch.dict(os.environ, {"AI_PROVIDER": "gemini"}), patch.object(
            tripverse, "generate_ai_text", return_value="{invalid json"
        ):
            response = self.request_story(itinerary_id)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["used_fallback"])
        self.assertEqual(response.get_json()["provider"], "local")

    def test_missing_or_unavailable_itinerary_returns_clear_error(self):
        self.assertEqual(self.client.post("/api/route-story", json={}).status_code, 400)
        for invalid_id in (True, 1.5, "01", -2):
            with self.subTest(itinerary_id=invalid_id):
                self.assertEqual(self.request_story(invalid_id).status_code, 400)
        self.assertEqual(self.request_story(999999).status_code, 404)

        other_user_id = None
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Another Traveller", "another-route-story@example.invalid", "unused"),
            )
            other_user_id = cursor.lastrowid
            db.commit()
        other_itinerary_id = self.save_itinerary(user_id=other_user_id)
        self.assertEqual(self.request_story(other_itinerary_id).status_code, 404)

    def test_incomplete_saved_trip_is_rejected_without_story_generation(self):
        itinerary_id = self.save_itinerary(trip={"destination": "Jaipur"})
        response = self.request_story(itinerary_id)
        self.assertEqual(response.status_code, 422)
        self.assertIn("incomplete", response.get_json()["error"].lower())

    def test_dashboard_wires_story_controls_and_frontend_export_mobile_rules(self):
        response = self.client.get("/dashboard")
        page = response.get_data(as_text=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn('id="routeStoryForm"', page)
        self.assertIn('id="routeStoryCopy"', page)
        self.assertIn('id="routeStoryDownload"', page)
        self.assertNotIn("COMING SOON", page)

        project_root = os.path.dirname(os.path.dirname(__file__))
        with open(os.path.join(project_root, "static", "main.js"), encoding="utf-8") as script:
            javascript = script.read()
        with open(os.path.join(project_root, "static", "style.css"), encoding="utf-8") as stylesheet:
            css = stylesheet.read()
        self.assertIn("navigator.clipboard.writeText", javascript)
        self.assertIn("URL.createObjectURL(blob)", javascript)
        self.assertIn("@media (max-width: 550px)", css)
        self.assertIn(".route-story-content", css)
        self.assertIn(".route-story-form-actions .button.is-loading::after", css)


if __name__ == "__main__":
    unittest.main()
