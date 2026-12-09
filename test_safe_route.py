import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import date, timedelta
from io import BytesIO
from unittest.mock import patch
from urllib.error import URLError

import app as tripverse


class SafeRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_database = tripverse.DATABASE
        cls.temporary_directory = tempfile.TemporaryDirectory()
        tripverse.DATABASE = os.path.join(cls.temporary_directory.name, "safe-route-test.db")
        tripverse.app.config["TESTING"] = True
        tripverse.init_db()
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            cursor = db.execute(
                "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
                ("Safe Route Test", "safe-route@example.invalid", "unused"),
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
            session["user_id"] = self.user_id

    def coordinates(self):
        return {
            "origin_coordinates": {
                "name": "Bhopal",
                "location": "Bhopal, Madhya Pradesh, India",
                "lat": 23.2599,
                "lon": 77.4126,
            },
            "destination_coordinates": {
                "name": "Pachmarhi",
                "location": "Pachmarhi, Madhya Pradesh, India",
                "lat": 22.4673,
                "lon": 78.4339,
            },
        }

    def payload(self, **overrides):
        payload = {
            "origin": "Bhopal",
            "destination": "Pachmarhi",
        }
        payload.update(overrides)
        return payload

    def osrm_response(self, route_count=1):
        routes = []
        for index in range(route_count):
            routes.append({
                "distance": 200000 + (index * 15000),
                "duration": 14400 + (index * 1200),
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [77.4126, 23.2599],
                        [77.8, 23.0],
                        [78.4339, 22.4673],
                    ],
                },
            })
        return BytesIO(json.dumps({"code": "Ok", "routes": routes}).encode("utf-8"))

    def test_valid_places_require_confirmation_then_return_route(self):
        matches = [
            {
                "name": name,
                "location": location,
                "lat": lat,
                "lon": lon,
            }
            for name, location, lat, lon in (
                ("Bhopal", "Bhopal, Madhya Pradesh, India", 23.2599, 77.4126),
                ("Pachmarhi", "Pachmarhi, Madhya Pradesh, India", 22.4673, 78.4339),
            )
        ]
        with patch("app.search_openstreetmap", side_effect=[[matches[0]], [matches[1]]]):
            selection_response = self.client.post("/api/safe-route", json=self.payload())

        self.assertEqual(selection_response.status_code, 200)
        selection = selection_response.get_json()
        self.assertTrue(selection["needs_selection"])
        self.assertEqual(selection["origin_candidates"][0]["name"], "Bhopal")
        self.assertEqual(selection["destination_candidates"][0]["name"], "Pachmarhi")

        route_payload = self.payload(**self.coordinates())
        with patch("app.urlopen", return_value=self.osrm_response()) as urlopen:
            response = self.client.post("/api/safe-route", json=route_payload)

        self.assertEqual(response.status_code, 200)
        route = response.get_json()
        self.assertEqual(route["routing_source"], "OSRM")
        self.assertEqual(len(route["routes"]), 1)
        self.assertEqual(route["routes"][0]["geometry"][0], [23.2599, 77.4126])
        self.assertIn("alternatives=true", urlopen.call_args.args[0].full_url)

    def test_missing_and_invalid_place_inputs_return_validation_errors(self):
        for payload in (
            {"origin": "", "destination": "Pachmarhi"},
            {"origin": "Bhopal", "destination": ""},
        ):
            response = self.client.post("/api/safe-route", json=payload)
            self.assertEqual(response.status_code, 400)
            self.assertIn("field_errors", response.get_json())

        with patch("app.search_openstreetmap", return_value=[]):
            response = self.client.post("/api/safe-route", json=self.payload())
        self.assertEqual(response.status_code, 404)
        self.assertIn("No matching place", response.get_json()["error"])

    def test_identical_coordinates_are_rejected(self):
        same_place = self.coordinates()
        same_place["destination_coordinates"] = dict(same_place["origin_coordinates"])
        response = self.client.post(
            "/api/safe-route",
            json=self.payload(**same_place),
        )
        self.assertEqual(response.status_code, 400)

    def test_osrm_alternatives_are_returned_only_when_service_has_them(self):
        with patch("app.urlopen", return_value=self.osrm_response(route_count=2)):
            response = self.client.post(
                "/api/safe-route",
                json=self.payload(**self.coordinates()),
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.get_json()["routes"]), 2)

    def test_route_service_and_geocoding_failures_return_offline_guidance(self):
        for network_error in (URLError("offline"), TimeoutError("timed out")):
            with patch("app.urlopen", side_effect=network_error):
                route_response = self.client.post(
                    "/api/safe-route",
                    json=self.payload(**self.coordinates()),
                )
            self.assertEqual(route_response.status_code, 503)
            route_data = route_response.get_json()
            self.assertTrue(route_data["offline"])
            self.assertIn("No distance", route_data["error"])
            self.assertTrue(route_data["safety_recommendations"])

        with patch("app.search_openstreetmap", side_effect=URLError("offline")):
            geocode_response = self.client.post(
                "/api/safe-route",
                json=self.payload(),
            )
        self.assertEqual(geocode_response.status_code, 503)
        self.assertTrue(geocode_response.get_json()["offline"])

    def test_invalid_osrm_response_does_not_create_route_data(self):
        invalid_response = BytesIO(b'{"code":"InvalidQuery","routes":[]}')
        with patch("app.urlopen", return_value=invalid_response):
            response = self.client.post(
                "/api/safe-route",
                json=self.payload(**self.coordinates()),
            )
        self.assertEqual(response.status_code, 502)
        self.assertTrue(response.get_json()["offline"])

    def test_dashboard_and_saved_trip_endpoint_supply_existing_locations(self):
        with closing(sqlite3.connect(tripverse.DATABASE)) as db:
            db.execute(
                """
                INSERT INTO smart_budget_plans
                    (user_id, destination, starting_city, days, travellers,
                     budget_inr, travel_style, estimate_json, start_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    self.user_id,
                    "Pachmarhi",
                    "Bhopal",
                    3,
                    2,
                    30000,
                    "comfort",
                    "{}",
                    (date.today() + timedelta(days=14)).isoformat(),
                ),
            )
            db.commit()

        trips_response = self.client.get("/api/journey/trips")
        self.assertEqual(trips_response.status_code, 200)
        trip = trips_response.get_json()["trips"][0]
        self.assertEqual(trip["starting_city"], "Bhopal")
        self.assertEqual(trip["destination"], "Pachmarhi")

        dashboard_response = self.client.get("/dashboard")
        page = dashboard_response.get_data(as_text=True)
        self.assertEqual(dashboard_response.status_code, 200)
        self.assertIn('id="safeRouteForm"', page)
        self.assertIn('id="safeRouteSavedTrip"', page)
        self.assertIn("PLAN A ROUTE", page)

    def test_frontend_has_tile_fallback_and_mobile_layout_rules(self):
        with open(
            os.path.join(os.path.dirname(__file__), "..", "static", "main.js"),
            encoding="utf-8",
        ) as script:
            javascript = script.read()
        with open(
            os.path.join(os.path.dirname(__file__), "..", "static", "style.css"),
            encoding="utf-8",
        ) as stylesheet:
            css = stylesheet.read()

        self.assertIn("Map tiles are unavailable offline.", javascript)
        self.assertIn("#safeRouteMap[hidden]", css)
        self.assertIn("@media (max-width: 550px)", css)
        self.assertIn(".safe-route-fields", css)


if __name__ == "__main__":
    unittest.main()
