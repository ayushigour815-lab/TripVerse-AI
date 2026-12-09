import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from urllib.error import URLError
from unittest.mock import patch

import app as tripverse


class WeatherWiseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_database = tripverse.DATABASE
        cls.temporary_directory = tempfile.TemporaryDirectory()
        tripverse.DATABASE = os.path.join(cls.temporary_directory.name, "weather-test.db")
        tripverse.app.config["TESTING"] = True
        tripverse.init_db()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Weather Test", "weather@example.invalid", "unused"),
            )
            cls.user_id = cursor.lastrowid
            db.commit()

    @classmethod
    def tearDownClass(cls):
        tripverse.DATABASE = cls.original_database
        cls.temporary_directory.cleanup()

    def setUp(self):
        self.client = tripverse.app.test_client()
        with self.client.session_transaction() as session:
            session["user_id"] = type(self).user_id

    def location(self):
        return {
            "name": "Bhopal",
            "admin1": "Madhya Pradesh",
            "country": "India",
            "latitude": 23.2599,
            "longitude": 77.4126,
        }

    def forecast_payload(self):
        first_day = date.today()
        dates = [
            first_day.isoformat(),
            (first_day + timedelta(days=1)).isoformat(),
        ]
        return {
            "timezone": "Asia/Kolkata",
            "current": {
                "time": first_day.isoformat() + "T10:00",
                "temperature_2m": 27.5,
                "relative_humidity_2m": 48,
                "apparent_temperature": 28.1,
                "weather_code": 1,
                "wind_speed_10m": 12,
                "precipitation": 0,
            },
            "daily": {
                "time": dates,
                "weather_code": [1, 61],
                "temperature_2m_max": [32, 29],
                "temperature_2m_min": [20, 21],
                "precipitation_probability_max": [10, 70],
                "precipitation_sum": [0, 8],
                "wind_speed_10m_max": [18, 24],
            },
        }

    def forecast_request(self, **overrides):
        payload = {
            "location": self.location(),
            "start_date": date.today().isoformat(),
            "days": 2,
        }
        payload.update(overrides)
        return payload

    def test_location_search_validates_and_returns_provider_results(self):
        locations = [{
            "id": 123,
            "name": "Bhopal",
            "admin1": "Madhya Pradesh",
            "country": "India",
            "country_code": "IN",
            "latitude": 23.2599,
            "longitude": 77.4126,
            "timezone": "Asia/Kolkata",
        }]
        with patch("app.search_open_meteo_locations", return_value=locations) as search:
            response = self.client.get("/api/weather/locations?q=Bhopal")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["locations"], locations)
        search.assert_called_once_with("Bhopal")
        self.assertEqual(
            self.client.get("/api/weather/locations?q=x").status_code,
            400,
        )

    def test_forecast_success_builds_report_and_signed_context(self):
        with patch(
            "app.fetch_open_meteo_forecast",
            return_value=self.forecast_payload(),
        ) as fetch:
            response = self.client.post(
                "/api/weather/forecast",
                json=self.forecast_request(),
            )
        self.assertEqual(response.status_code, 200)
        report = response.get_json()["weather"]
        self.assertEqual(report["location"]["name"], "Bhopal")
        self.assertEqual(report["current"]["temperature_c"], 27.5)
        self.assertEqual(len(report["forecast"]), 2)
        self.assertEqual(report["source"], "Open-Meteo forecast models")
        self.assertTrue(report["context_token"])
        fetch.assert_called_once_with(23.2599, 77.4126)

    def test_invalid_forecast_input_and_unavailable_provider_are_handled(self):
        invalid = self.forecast_request(
            location={**self.location(), "latitude": float("inf")},
        )
        with patch("app.fetch_open_meteo_forecast") as fetch:
            response = self.client.post("/api/weather/forecast", json=invalid)
        self.assertEqual(response.status_code, 400)
        fetch.assert_not_called()

        with patch(
            "app.fetch_open_meteo_forecast",
            side_effect=URLError("simulated offline"),
        ):
            unavailable = self.client.post(
                "/api/weather/forecast",
                json=self.forecast_request(),
            )
        self.assertEqual(unavailable.status_code, 502)
        self.assertIn("temporarily unavailable", unavailable.get_json()["error"])

    def test_packing_advice_requires_valid_context_and_validates_provider_response(self):
        invalid = self.client.post(
            "/api/weather/packing",
            json={"context_token": "not-a-signed-context"},
        )
        self.assertEqual(invalid.status_code, 400)

        with patch(
            "app.fetch_open_meteo_forecast",
            return_value=self.forecast_payload(),
        ):
            forecast = self.client.post(
                "/api/weather/forecast",
                json=self.forecast_request(),
            )
        self.assertEqual(forecast.status_code, 200)
        context_token = forecast.get_json()["weather"]["context_token"]
        items = [
            "Light layers",
            "Comfortable walking shoes",
            "Rain jacket",
            "Sun protection",
            "Reusable water bottle",
            "Personal medicines",
        ]
        with patch(
            "app.generate_ai_text",
            return_value=json.dumps({"packing_items": items}),
        ):
            response = self.client.post(
                "/api/weather/packing",
                json={"context_token": context_token},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["packing_items"], items)


if __name__ == "__main__":
    unittest.main()
