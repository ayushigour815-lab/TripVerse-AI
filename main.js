document.addEventListener("DOMContentLoaded", () => {

    // Loading screen
    const loader = document.getElementById("loader");

    if (loader) {
        window.addEventListener("load", () => {
            setTimeout(() => {
                loader.classList.add("hide");
            }, 500);
        });
    }

    // Mobile navigation
    const menuToggle = document.getElementById("menuToggle");
    const navLinks = document.getElementById("navLinks");

    if (menuToggle && navLinks) {
        menuToggle.addEventListener("click", () => {
            navLinks.classList.toggle("open");
        });

        document.querySelectorAll(".nav-links a").forEach(link => {
            link.addEventListener("click", () => {
                navLinks.classList.remove("open");
            });
        });
    }

    // Reveal elements on scroll
    const revealElements = document.querySelectorAll(
        ".intro, .destination-card, .globe-copy, .globe-stage, " +
        ".planner-heading, .planner-panel, .feature-row, .closing-content"
    );

    revealElements.forEach(element => {
        element.classList.add("reveal");
    });

    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver((entries, obs) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("visible");
                    obs.unobserve(entry.target);
                }
            });
        }, {
            threshold: 0.12
        });

        revealElements.forEach(element => observer.observe(element));
    } else {
        revealElements.forEach(element => element.classList.add("visible"));
    }

    // Planner preview
    const plannerForm = document.getElementById("plannerForm");
    const feedback = document.getElementById("plannerFeedback");

    if (plannerForm && feedback) {
        plannerForm.addEventListener("submit", event => {
            event.preventDefault();

            const origin = document.getElementById("origin").value.trim();
            const destination = document.getElementById("destination").value.trim();
            const duration = document.getElementById("duration").value;
            const budget = document.getElementById("budget").value;

            if (!origin || !destination) {
                feedback.textContent = "Please enter your starting point and destination.";
                return;
            }

            feedback.textContent =
                `Journey preview saved: ${origin} to ${destination} · ` +
                `${duration} days · ${budget} budget. Sign in to create a full itinerary with TripMind AI.`;

            feedback.style.color = "#B45F37";
        });
    }

    let refreshJourneyItineraries = null;
    let refreshJourneySummary = null;

    // TripMind AI dashboard planner
    const tripPlannerForm = document.getElementById("tripPlannerForm");

    if (tripPlannerForm) {
        const status = document.getElementById("tripPlannerStatus");
        const submitButton = document.getElementById("tripPlannerSubmit");
        const results = document.getElementById("tripPlanResults");
        const planTitle = document.getElementById("tripPlanTitle");
        const planMeta = document.getElementById("tripPlanMeta");
        const planTotal = document.getElementById("tripPlanTotal");
        const planDays = document.getElementById("tripPlanDays");
        const planTips = document.getElementById("tripPlanTips");
        const currency = new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 0
        });

        const appendTextList = (container, heading, items) => {
            const section = document.createElement("section");
            const title = document.createElement("h5");
            const list = document.createElement("ul");

            title.textContent = heading;
            section.appendChild(title);
            (Array.isArray(items) ? items : []).forEach(item => {
                const listItem = document.createElement("li");
                listItem.textContent = item;
                list.appendChild(listItem);
            });
            if (!list.childElementCount) {
                const listItem = document.createElement("li");
                listItem.textContent = "No recommendations available for this day.";
                list.appendChild(listItem);
            }
            section.appendChild(list);
            container.appendChild(section);
        };

        const renderTripPlan = itinerary => {
            if (!itinerary || !Array.isArray(itinerary.days) || !itinerary.days.length) {
                throw new Error("TripMind returned an empty itinerary. Please try again.");
            }
            planTitle.textContent = `${itinerary.destination} — your itinerary`;
            planMeta.textContent =
                `${itinerary.starting_city} · ${itinerary.travellers} traveller(s) · ` +
                `departing ${itinerary.travel_date}`;
            planTotal.textContent = currency.format(itinerary.total_estimated_cost_inr);
            planDays.textContent = "";
            planTips.textContent = "";

            itinerary.days.forEach(day => {
                const card = document.createElement("article");
                const heading = document.createElement("div");
                const label = document.createElement("span");
                const title = document.createElement("h4");
                const expense = document.createElement("p");

                card.className = "tripmind-day-card";
                heading.className = "tripmind-day-card-heading";
                label.textContent = `DAY ${day.day} · ${day.date}`;
                title.textContent = day.title || "Explore at your own pace";
                expense.className = "tripmind-day-expense";
                expense.textContent = `Approximate daily expenses · ${currency.format(day.estimated_expenses_inr || 0)}`;
                heading.appendChild(label);
                heading.appendChild(title);
                card.appendChild(heading);
                appendTextList(card, "Recommended activities", day.activities);
                appendTextList(card, "Suggested attractions", day.suggested_attractions);
                appendTextList(card, "Food to look for", day.food_recommendations);
                card.appendChild(expense);
                planDays.appendChild(card);
            });

            (Array.isArray(itinerary.travel_tips) ? itinerary.travel_tips : []).forEach(tip => {
                const item = document.createElement("li");
                item.textContent = tip;
                planTips.appendChild(item);
            });
            results.hidden = false;
        };

        tripPlannerForm.addEventListener("submit", async event => {
            event.preventDefault();

            const selectedInterests = Array.from(
                tripPlannerForm.querySelectorAll('input[name="interests"]:checked')
            ).map(input => input.value);

            if (!selectedInterests.length) {
                status.textContent = "Choose at least one interest to personalize your itinerary.";
                status.classList.add("is-error");
                tripPlannerForm.querySelector(".tripmind-interests").focus();
                return;
            }

            const formValues = new FormData(tripPlannerForm);
            const payload = Object.fromEntries(formValues.entries());
            payload.interests = selectedInterests;

            status.textContent = "TripMind AI is shaping your itinerary…";
            status.classList.remove("is-error");
            results.hidden = true;
            submitButton.disabled = true;
            submitButton.classList.add("is-loading");
            tripPlannerForm.setAttribute("aria-busy", "true");

            try {
                const response = await fetch(tripPlannerForm.action, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to create an itinerary.");
                }
                let data;
                try {
                    data = await response.json();
                } catch (error) {
                    throw new Error("The server returned an unreadable response. Please try again.");
                }

                if (!response.ok) {
                    if (data.itinerary) {
                        renderTripPlan(data.itinerary);
                    }
                    const fieldErrors = data.field_errors
                        ? Object.values(data.field_errors).join(" ")
                        : "";
                    throw new Error(
                        [data.error || "TripMind AI could not create your itinerary.", fieldErrors]
                            .filter(Boolean)
                            .join(" ")
                    );
                }

                const itinerary = data.itinerary;
                renderTripPlan(itinerary);
                status.textContent = data.saved === false
                    ? "The itinerary is shown above but was not saved to My Journey."
                    : "Your itinerary is ready and saved to My Journey. All costs are approximate; review before booking.";
                if (data.saved === false) {
                    status.classList.add("is-error");
                    results.scrollIntoView({ behavior: "smooth", block: "start" });
                    return;
                }
                if (refreshJourneyItineraries) {
                    try {
                        await refreshJourneyItineraries();
                    } catch (error) {
                        status.textContent =
                            `Itinerary saved, but My Journey could not refresh: ${error.message}`;
                    }
                }
                results.scrollIntoView({ behavior: "smooth", block: "start" });
            } catch (error) {
                status.textContent = error.message || "TripMind AI is unavailable right now. Please try again.";
                status.classList.add("is-error");
            } finally {
                submitButton.disabled = false;
                submitButton.classList.remove("is-loading");
                tripPlannerForm.removeAttribute("aria-busy");
            }
        });
    }

    // WeatherWise destination forecasts and TripMind handoff
    const weatherWiseForm = document.getElementById("weatherWiseSearchForm");

    if (weatherWiseForm) {
        const locationSearchButton = document.getElementById("weatherWiseLocationSearch");
        const locationSelect = document.getElementById("weatherWiseLocationSelect");
        const savedTripSelect = document.getElementById("weatherWiseSavedTrip");
        const savedPlaceSelect = document.getElementById("weatherWiseSavedPlace");
        const checkButton = document.getElementById("weatherWiseCheckButton");
        const status = document.getElementById("weatherWiseStatus");
        const results = document.getElementById("weatherWiseResults");
        const packingButton = document.getElementById("weatherWisePackingButton");
        const packingStatus = document.getElementById("weatherWisePackingStatus");
        const packingList = document.getElementById("weatherWisePackingList");
        const tripMindButton = document.getElementById("weatherWiseTripMindButton");
        const tripMindStatus = document.getElementById("weatherWiseTripMindStatus");
        const selectedLocations = new Map();
        const savedTrips = new Map();
        let selectedLocation = null;
        let weatherReport = null;

        const weatherNumber = (value, unit) =>
            value === null || value === undefined ? "Not available" : `${value}${unit}`;

        const clearWeatherSelection = () => {
            selectedLocation = null;
            checkButton.disabled = true;
            locationSelect.value = "";
        };

        const appendLocationOption = (key, location, label) => {
            const option = document.createElement("option");
            option.value = key;
            option.textContent = label;
            locationSelect.appendChild(option);
            selectedLocations.set(key, location);
        };

        const searchLocations = async query => {
            const searchUrl = new URL("/api/weather/locations", window.location.origin);
            searchUrl.searchParams.set("q", query);
            const response = await fetch(searchUrl, {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            if (response.redirected) {
                throw new Error("Your session may have expired. Sign in again to check weather.");
            }
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Weather location search could not be completed.");
            }
            return data.locations;
        };

        const resetWeatherResult = () => {
            weatherReport = null;
            results.hidden = true;
            packingList.textContent = "";
            packingStatus.textContent = "";
            tripMindStatus.textContent = "";
        };

        const createRecommendationList = (container, recommendations) => {
            container.textContent = "";
            recommendations.forEach(recommendation => {
                const item = document.createElement("li");
                item.textContent = recommendation;
                container.appendChild(item);
            });
        };

        const renderWeather = report => {
            weatherReport = report;
            const current = report.current;
            const locationParts = [
                report.location.display_name,
                report.location.timezone
            ].filter(Boolean);
            document.getElementById("weatherWisePlaceName").textContent =
                locationParts.join(" · ");
            document.getElementById("weatherWiseCondition").textContent = current.condition;
            document.getElementById("weatherWiseTemperature").textContent =
                weatherNumber(current.temperature_c, "°C");
            document.getElementById("weatherWiseFeelsLike").textContent =
                weatherNumber(current.feels_like_c, "°C");
            document.getElementById("weatherWiseHumidity").textContent =
                weatherNumber(current.humidity_percent, "%");
            document.getElementById("weatherWiseWind").textContent =
                weatherNumber(current.wind_speed_kmh, " km/h");
            const fetchedAt = new Date(report.fetched_at);
            const fetchedLabel = Number.isNaN(fetchedAt.getTime())
                ? report.fetched_at
                : fetchedAt.toLocaleString();
            document.getElementById("weatherWiseObserved").textContent =
                `Weather observation: ${current.time || "time unavailable"} · Last updated ${fetchedLabel}`;
            document.getElementById("weatherWiseAlertDisclaimer").textContent =
                report.alert_note;
            document.getElementById("weatherWiseForecastNote").textContent =
                report.forecast_note;
            document.getElementById("weatherWiseRecommendationHeading").textContent =
                `${current.condition} · flexible activity ideas`;
            createRecommendationList(
                document.getElementById("weatherWiseRecommendations"),
                report.recommendations
            );

            const alertList = document.getElementById("weatherWiseAlerts");
            alertList.textContent = "";
            report.alerts.forEach(alert => {
                const item = document.createElement("li");
                const title = document.createElement("strong");
                const detail = document.createElement("span");
                item.className = `weatherwise-alert weatherwise-alert-${alert.level}`;
                title.textContent = alert.title;
                detail.textContent = alert.detail;
                item.appendChild(title);
                item.appendChild(detail);
                alertList.appendChild(item);
            });

            const forecastList = document.getElementById("weatherWiseForecast");
            forecastList.textContent = "";
            if (!report.forecast.length) {
                const unavailable = document.createElement("p");
                unavailable.className = "weatherwise-empty";
                unavailable.textContent =
                    "The provider did not return daily forecast details for these dates. Current weather is still shown.";
                forecastList.appendChild(unavailable);
            }
            report.forecast.forEach(day => {
                const card = document.createElement("article");
                const dateLabel = document.createElement("span");
                const condition = document.createElement("strong");
                const temperatures = document.createElement("p");
                const precipitation = document.createElement("p");
                const wind = document.createElement("p");
                const suggestion = document.createElement("small");
                const formattedDate = new Date(`${day.date}T12:00:00`);
                dateLabel.textContent = Number.isNaN(formattedDate.getTime())
                    ? day.date
                    : formattedDate.toLocaleDateString(undefined, {
                        weekday: "short",
                        day: "numeric",
                        month: "short"
                    });
                condition.textContent = day.condition;
                temperatures.textContent =
                    `${weatherNumber(day.temperature_min_c, "°C")} low · ` +
                    `${weatherNumber(day.temperature_max_c, "°C")} high`;
                precipitation.textContent =
                    `Rain chance ${weatherNumber(day.precipitation_probability_max, "%")} · ` +
                    `${weatherNumber(day.precipitation_sum_mm, " mm")} precipitation`;
                wind.textContent = `Wind up to ${weatherNumber(day.wind_speed_max_kmh, " km/h")}`;
                suggestion.textContent = day.recommendations[0] || "";
                card.className = "weatherwise-forecast-card";
                card.appendChild(dateLabel);
                card.appendChild(condition);
                card.appendChild(temperatures);
                card.appendChild(precipitation);
                card.appendChild(wind);
                card.appendChild(suggestion);
                forecastList.appendChild(card);
            });
            results.hidden = false;
        };

        const setSavedTripOptions = plans => {
            savedTripSelect.textContent = "";
            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "Choose a saved trip plan";
            savedTripSelect.appendChild(placeholder);
            plans.forEach(plan => {
                const key = String(plan.id);
                savedTrips.set(key, plan);
                const option = document.createElement("option");
                option.value = key;
                option.textContent =
                    `${plan.destination} · ${plan.days} days · ${plan.travel_style}`;
                savedTripSelect.appendChild(option);
            });
        };

        const setSavedPlaceOptions = favorites => {
            savedPlaceSelect.textContent = "";
            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "Choose a saved destination";
            savedPlaceSelect.appendChild(placeholder);
            favorites.forEach((place, index) => {
                const key = `favorite:${index}`;
                const location = {
                    name: place.name,
                    location_label: place.location,
                    latitude: Number(place.lat),
                    longitude: Number(place.lon)
                };
                const option = document.createElement("option");
                option.value = key;
                option.textContent = `${place.name} · ${place.location}`;
                option.dataset.locationKey = key;
                selectedLocations.set(key, location);
                savedPlaceSelect.appendChild(option);
            });
        };

        const loadSavedWeatherChoices = async () => {
            const results = await Promise.all([
                fetch("/api/smart-budget/plans", {
                    credentials: "same-origin",
                    headers: { "Accept": "application/json" }
                }),
                fetch("/api/destinations/favorites", {
                    credentials: "same-origin",
                    headers: { "Accept": "application/json" }
                })
            ]);
            const [plansResponse, placesResponse] = results;
            if (plansResponse.redirected || placesResponse.redirected) {
                throw new Error("Your session may have expired. Sign in again to load saved trips.");
            }
            const [plansData, placesData] = await Promise.all([
                plansResponse.json(),
                placesResponse.json()
            ]);
            if (!plansResponse.ok || !placesResponse.ok) {
                throw new Error(
                    plansData.error || placesData.error || "Could not load your saved travel choices."
                );
            }
            setSavedTripOptions(plansData.plans);
            setSavedPlaceOptions(placesData.favorites);
        };

        locationSearchButton.addEventListener("click", async () => {
            const query = document.getElementById("weatherWiseQuery").value.trim();
            if (query.length < 2) {
                status.textContent = "Enter at least two characters to search for a place.";
                return;
            }
            locationSearchButton.disabled = true;
            status.classList.remove("is-error");
            status.textContent = "Searching Open-Meteo locations…";
            clearWeatherSelection();
            resetWeatherResult();
            try {
                const locations = await searchLocations(query);
                locationSelect.textContent = "";
                const placeholder = document.createElement("option");
                placeholder.value = "";
                placeholder.textContent = locations.length
                    ? "Select the matching destination"
                    : "No matching destinations";
                locationSelect.appendChild(placeholder);
                locations.forEach((location, index) => {
                    const key = `search:${index}`;
                    const label = [
                        location.name,
                        location.admin1,
                        location.country
                    ].filter(Boolean).join(", ");
                    appendLocationOption(key, location, label);
                });
                status.textContent = locations.length
                    ? `${locations.length} matching location(s). Select the right place, then check its forecast.`
                    : "No locations found. Try a nearby city or a longer place name.";
            } catch (error) {
                status.textContent = error.message || "Weather location search is unavailable.";
                status.classList.add("is-error");
            } finally {
                locationSearchButton.disabled = false;
            }
        });

        locationSelect.addEventListener("change", () => {
            selectedLocation = selectedLocations.get(locationSelect.value) || null;
            savedPlaceSelect.value = "";
            checkButton.disabled = !selectedLocation;
            resetWeatherResult();
            status.classList.remove("is-error");
            status.textContent = selectedLocation
                ? "Destination selected. Check current conditions and the forecast."
                : "Select a location before checking its weather.";
        });

        savedPlaceSelect.addEventListener("change", () => {
            if (!savedPlaceSelect.value) {
                return;
            }
            const option = savedPlaceSelect.selectedOptions[0];
            selectedLocation = selectedLocations.get(option.dataset.locationKey) || null;
            if (!selectedLocation) {
                status.textContent = "That saved place does not have usable coordinates.";
                status.classList.add("is-error");
                return;
            }
            document.getElementById("weatherWiseQuery").value = selectedLocation.name;
            locationSelect.textContent = "";
            appendLocationOption(option.dataset.locationKey, selectedLocation, option.textContent);
            locationSelect.value = option.dataset.locationKey;
            checkButton.disabled = false;
            resetWeatherResult();
            status.classList.remove("is-error");
            status.textContent = "Saved Explore360 destination selected. Check its current weather.";
        });

        savedTripSelect.addEventListener("change", async () => {
            const plan = savedTrips.get(savedTripSelect.value);
            if (!plan) {
                return;
            }
            document.getElementById("weatherWiseQuery").value = plan.destination;
            document.getElementById("weatherWiseDays").value = plan.days;
            clearWeatherSelection();
            resetWeatherResult();
            status.classList.remove("is-error");
            status.textContent = "Searching for your saved trip destination…";
            try {
                const locations = await searchLocations(plan.destination);
                locationSelect.textContent = "";
                const placeholder = document.createElement("option");
                placeholder.value = "";
                placeholder.textContent = locations.length
                    ? "Select the matching destination"
                    : "No matching destinations";
                locationSelect.appendChild(placeholder);
                locations.forEach((location, index) => {
                    const key = `search:${index}`;
                    appendLocationOption(
                        key,
                        location,
                        [location.name, location.admin1, location.country].filter(Boolean).join(", ")
                    );
                });
                status.textContent = locations.length
                    ? "Select the matching destination and choose your first travel date."
                    : "No location matched this saved plan. Search for the city manually.";
            } catch (error) {
                status.textContent = error.message || "Could not find the saved trip destination.";
                status.classList.add("is-error");
            }
        });

        document.getElementById("weatherWiseQuery").addEventListener("input", () => {
            clearWeatherSelection();
            resetWeatherResult();
            savedTripSelect.value = "";
            savedPlaceSelect.value = "";
        });
        document.getElementById("weatherWiseStartDate").addEventListener("change", resetWeatherResult);
        document.getElementById("weatherWiseDays").addEventListener("input", resetWeatherResult);

        weatherWiseForm.addEventListener("submit", async event => {
            event.preventDefault();
            if (!selectedLocation) {
                status.textContent = "Search for a destination or choose a saved Explore360 place.";
                status.classList.add("is-error");
                return;
            }
            checkButton.disabled = true;
            weatherWiseForm.setAttribute("aria-busy", "true");
            status.classList.remove("is-error");
            status.textContent = "Loading current conditions and the selected travel dates…";
            resetWeatherResult();
            try {
                const response = await fetch(weatherWiseForm.action, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        location: selectedLocation,
                        start_date: document.getElementById("weatherWiseStartDate").value,
                        days: document.getElementById("weatherWiseDays").value
                    })
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to check weather.");
                }
                const data = await response.json();
                if (!response.ok) {
                    const details = data.field_errors
                        ? Object.values(data.field_errors).join(" ")
                        : "";
                    throw new Error([data.error || "Could not retrieve destination weather.", details].filter(Boolean).join(" "));
                }
                renderWeather(data.weather);
                status.textContent =
                    `Weather report ready for ${data.weather.location.display_name}. ` +
                    "Forecast values are model-based and may change.";
            } catch (error) {
                status.textContent = error.message || "Weather data is temporarily unavailable.";
                status.classList.add("is-error");
            } finally {
                checkButton.disabled = !selectedLocation;
                weatherWiseForm.removeAttribute("aria-busy");
            }
        });

        packingButton.addEventListener("click", async () => {
            if (!weatherReport) {
                packingStatus.textContent = "Check a destination forecast before requesting packing advice.";
                return;
            }
            packingButton.disabled = true;
            packingStatus.classList.remove("is-error");
            packingStatus.textContent = "WeatherWise AI is preparing a forecast-aware packing list…";
            packingList.textContent = "";
            try {
                const response = await fetch("/api/weather/packing", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ context_token: weatherReport.context_token })
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again for packing advice.");
                }
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error || "Could not prepare packing advice.");
                }
                createRecommendationList(packingList, data.packing_items);
                packingStatus.textContent = data.disclaimer;
            } catch (error) {
                packingStatus.textContent = error.message || "WeatherWise AI is unavailable right now.";
                packingStatus.classList.add("is-error");
            } finally {
                packingButton.disabled = false;
            }
        });

        tripMindButton.addEventListener("click", () => {
            if (!weatherReport || !tripPlannerForm) {
                return;
            }
            const destinationInput = tripPlannerForm.querySelector('input[name="destination"]');
            const dateInput = tripPlannerForm.querySelector('input[name="travel_date"]');
            const daysInput = tripPlannerForm.querySelector('input[name="days"]');
            destinationInput.value = weatherReport.location.name;
            dateInput.value = weatherReport.requested_start_date;
            daysInput.value = weatherReport.requested_days;
            document.getElementById("tripPlannerWeatherContext").value =
                weatherReport.context_token;
            tripMindStatus.textContent =
                "Destination, travel dates and verified forecast context added to TripMind.";
            document.getElementById("tripmind").scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
            destinationInput.focus({ preventScroll: true });
        });

        if (tripPlannerForm) {
            [
                tripPlannerForm.querySelector('input[name="destination"]'),
                tripPlannerForm.querySelector('input[name="travel_date"]'),
                tripPlannerForm.querySelector('input[name="days"]')
            ].forEach(input => {
                input.addEventListener("input", () => {
                    document.getElementById("tripPlannerWeatherContext").value = "";
                });
                input.addEventListener("change", () => {
                    document.getElementById("tripPlannerWeatherContext").value = "";
                });
            });
        }

        loadSavedWeatherChoices().catch(error => {
            status.textContent = error.message || "Could not load saved trips and destinations.";
            status.classList.add("is-error");
        });
    }

    // SafeRoute road planning
    const safeRouteForm = document.getElementById("safeRouteForm");

    if (safeRouteForm) {
        const status = document.getElementById("safeRouteStatus");
        const submitButton = document.getElementById("safeRouteSubmit");
        const originInput = document.getElementById("safeRouteOrigin");
        const destinationInput = document.getElementById("safeRouteDestination");
        const savedTripSelect = document.getElementById("safeRouteSavedTrip");
        const originMatchGroup = document.getElementById("safeRouteOriginMatchGroup");
        const destinationMatchGroup = document.getElementById("safeRouteDestinationMatchGroup");
        const originMatch = document.getElementById("safeRouteOriginMatch");
        const destinationMatch = document.getElementById("safeRouteDestinationMatch");
        const results = document.getElementById("safeRouteResults");
        const routeTitle = document.getElementById("safeRouteTitle");
        const routeSource = document.getElementById("safeRouteSource");
        const routeDistance = document.getElementById("safeRouteDistance");
        const routeDuration = document.getElementById("safeRouteDuration");
        const alternativeGroup = document.getElementById("safeRouteAlternativeGroup");
        const alternativeSelect = document.getElementById("safeRouteAlternative");
        const mapShell = document.getElementById("safeRouteMapShell");
        const mapElement = document.getElementById("safeRouteMap");
        const mapFallback = document.getElementById("safeRouteMapFallback");
        const originCandidates = new Map();
        const destinationCandidates = new Map();
        const savedTrips = new Map();
        let routes = [];
        let routeMap = null;
        let routeLine = null;
        let mapTilesUnavailable = false;

        const setStatus = (message, isError) => {
            status.textContent = message;
            status.classList.toggle("is-error", Boolean(isError));
        };

        const clearPlaceMatches = () => {
            originCandidates.clear();
            destinationCandidates.clear();
            originMatch.textContent = "";
            destinationMatch.textContent = "";
            originMatchGroup.hidden = true;
            destinationMatchGroup.hidden = true;
        };

        const formatDuration = seconds => {
            const totalMinutes = Math.max(0, Math.round(seconds / 60));
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            return hours ? `${hours} hr ${minutes} min` : `${minutes} min`;
        };

        const renderRoute = index => {
            const route = routes[index];
            if (!route) {
                return;
            }
            const distanceKm = route.distance_meters / 1000;
            routeDistance.textContent =
                `${distanceKm.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
            routeDuration.textContent = formatDuration(route.duration_seconds);

            if (!mapShell.hidden) {
                if (typeof L === "undefined") {
                    mapElement.hidden = true;
                    mapFallback.hidden = false;
                    mapFallback.textContent =
                        "The map library is unavailable. Route distance and duration are still shown above.";
                    return;
                }
                try {
                    if (!routeMap) {
                        routeMap = L.map(mapElement, { scrollWheelZoom: false });
                        const tiles = L.tileLayer(
                            "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                            {
                                maxZoom: 19,
                                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
                            }
                        ).addTo(routeMap);
                        tiles.on("tileerror", () => {
                            mapTilesUnavailable = true;
                            mapElement.hidden = true;
                            mapFallback.hidden = false;
                            mapFallback.textContent =
                                "Map tiles are unavailable offline. Route details remain available above.";
                        });
                    }
                    if (mapTilesUnavailable) {
                        return;
                    }
                    mapElement.hidden = false;
                    mapFallback.hidden = true;
                    if (!routeLine) {
                        routeLine = L.polyline(route.geometry, {
                            color: "#B98A55",
                            weight: 5,
                            opacity: .9
                        }).addTo(routeMap);
                    } else {
                        routeLine.setLatLngs(route.geometry);
                    }
                    routeMap.invalidateSize();
                    routeMap.fitBounds(routeLine.getBounds(), { padding: [24, 24] });
                } catch (error) {
                    console.error("SafeRoute map initialization failed.", error);
                    mapElement.hidden = true;
                    mapFallback.hidden = false;
                    mapFallback.textContent =
                        "The map could not be initialized. Route distance and duration are still available.";
                }
            }
        };

        const populatePlaceMatches = (field, candidates) => {
            const select = field === "origin" ? originMatch : destinationMatch;
            const group = field === "origin" ? originMatchGroup : destinationMatchGroup;
            const candidateMap = field === "origin" ? originCandidates : destinationCandidates;
            select.textContent = "";
            candidateMap.clear();
            candidates.forEach((candidate, index) => {
                const key = String(index);
                const option = document.createElement("option");
                option.value = key;
                option.textContent = `${candidate.name} · ${candidate.location}`;
                candidateMap.set(key, candidate);
                select.appendChild(option);
            });
            group.hidden = !candidates.length;
        };

        const loadSavedTrips = async () => {
            const response = await fetch("/api/journey/trips", {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            if (response.redirected) {
                throw new Error("Your session may have expired.");
            }
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Saved trips could not be loaded.");
            }
            data.trips.forEach(trip => {
                const key = String(trip.id);
                savedTrips.set(key, trip);
                const option = document.createElement("option");
                option.value = key;
                option.textContent = `${trip.destination} · ${trip.days} day(s)`;
                savedTripSelect.appendChild(option);
            });
        };

        [originInput, destinationInput].forEach(input => {
            input.addEventListener("input", () => {
                clearPlaceMatches();
                results.hidden = true;
            });
        });

        savedTripSelect.addEventListener("change", () => {
            const trip = savedTrips.get(savedTripSelect.value);
            if (!trip) {
                return;
            }
            if (trip.starting_city) {
                originInput.value = trip.starting_city;
            }
            destinationInput.value = trip.destination;
            clearPlaceMatches();
            results.hidden = true;
            setStatus(
                trip.starting_city
                    ? "Saved trip locations filled in. Confirm the matching places to continue."
                    : "Destination filled from your saved trip. Enter a starting point to continue.",
                false
            );
        });

        safeRouteForm.addEventListener("submit", async event => {
            event.preventDefault();
            if (!safeRouteForm.reportValidity()) {
                return;
            }
            submitButton.disabled = true;
            submitButton.textContent = "Checking route…";
            safeRouteForm.setAttribute("aria-busy", "true");
            results.hidden = true;
            setStatus("Finding matching places and checking available road routes…", false);

            const payload = {
                origin: originInput.value.trim(),
                destination: destinationInput.value.trim()
            };
            const selectedOrigin = originCandidates.get(originMatch.value);
            const selectedDestination = destinationCandidates.get(destinationMatch.value);
            if (selectedOrigin) {
                payload.origin_coordinates = selectedOrigin;
            }
            if (selectedDestination) {
                payload.destination_coordinates = selectedDestination;
            }

            try {
                const response = await fetch(safeRouteForm.action, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to plan a route.");
                }
                let data;
                try {
                    data = await response.json();
                } catch (error) {
                    throw new Error("The route service returned an unreadable response. Please try again.");
                }
                if (!response.ok) {
                    throw new Error(
                        [data.error || "A road route could not be found.",
                            data.field_errors ? Object.values(data.field_errors).join(" ") : ""]
                            .filter(Boolean)
                            .join(" ")
                    );
                }

                if (data.needs_selection) {
                    populatePlaceMatches("origin", data.origin_candidates);
                    populatePlaceMatches("destination", data.destination_candidates);
                    setStatus("Choose the matching starting point and destination, then submit again.", false);
                    return;
                }

                routes = Array.isArray(data.routes) ? data.routes : [];
                if (!routes.length) {
                    throw new Error("No road route was returned. No distance or directions are available.");
                }
                routeTitle.textContent =
                    `${data.origin.name || payload.origin} → ${data.destination.name || payload.destination}`;
                routeSource.textContent =
                    `Route distance and estimated duration from ${data.routing_source}. No live traffic or closure data.`;
                alternativeSelect.textContent = "";
                routes.forEach((route, index) => {
                    const option = document.createElement("option");
                    option.value = String(index);
                    option.textContent =
                        `Route ${index + 1} · ${(route.distance_meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km · ${formatDuration(route.duration_seconds)}`;
                    alternativeSelect.appendChild(option);
                });
                alternativeGroup.hidden = routes.length < 2;
                results.hidden = false;
                mapShell.hidden = false;
                renderRoute(0);
                setStatus(
                    `${routes.length} route option(s) returned by OSRM. General safety advice is listed below.`,
                    false
                );
            } catch (error) {
                setStatus(
                    error.message || "Route services are offline. Use the general safety guidance below.",
                    true
                );
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = "Find a road route ↗";
                safeRouteForm.removeAttribute("aria-busy");
            }
        });

        alternativeSelect.addEventListener("change", () => {
            renderRoute(Number(alternativeSelect.value));
        });

        loadSavedTrips().catch(error => {
            setStatus(
                `${error.message} You can still enter route locations manually.`,
                false
            );
        });
    }

    // RouteStory saved-itinerary journal
    const routeStoryForm = document.getElementById("routeStoryForm");

    if (routeStoryForm) {
        const itinerarySelect = document.getElementById("routeStoryItinerary");
        const originInput = document.getElementById("routeStoryOrigin");
        const destinationInput = document.getElementById("routeStoryDestination");
        const durationInput = document.getElementById("routeStoryDuration");
        const submitButton = document.getElementById("routeStorySubmit");
        const status = document.getElementById("routeStoryStatus");
        const results = document.getElementById("routeStoryResults");
        const title = document.getElementById("routeStoryTitle");
        const provider = document.getElementById("routeStoryProvider");
        const sourceNote = document.getElementById("routeStorySourceNote");
        const content = document.getElementById("routeStoryContent");
        const actions = document.getElementById("routeStoryActions");
        const copyButton = document.getElementById("routeStoryCopy");
        const downloadButton = document.getElementById("routeStoryDownload");
        const itineraries = new Map();
        let currentStoryText = "";

        const setStatus = (message, isError) => {
            status.textContent = message;
            status.classList.toggle("is-error", Boolean(isError));
        };

        const appendStorySection = (heading, paragraphs, isList) => {
            const section = document.createElement("section");
            const sectionHeading = document.createElement("h4");
            sectionHeading.textContent = heading;
            section.appendChild(sectionHeading);

            if (isList) {
                const list = document.createElement("ul");
                if (paragraphs.length) {
                    paragraphs.forEach(text => {
                        const item = document.createElement("li");
                        item.textContent = text;
                        list.appendChild(item);
                    });
                } else {
                    const item = document.createElement("li");
                    item.textContent = "No recommendations were recorded for this section.";
                    list.appendChild(item);
                }
                section.appendChild(list);
            } else {
                paragraphs.forEach(text => {
                    const paragraph = document.createElement("p");
                    paragraph.textContent = text;
                    section.appendChild(paragraph);
                });
            }
            content.appendChild(section);
        };

        const storyAsText = story => {
            const lines = [
                "ROUTESTORY",
                title.textContent,
                "",
                "JOURNEY INTRODUCTION",
                story.journey_introduction,
                "",
                "DAY-WISE TRAVEL NARRATIVE"
            ];
            story.day_wise_narrative.forEach(day => {
                lines.push("", `DAY ${day.day} · ${day.title}`, day.narrative);
            });
            [
                ["INTERESTING PLACES FROM THE ITINERARY", story.interesting_places_along_route],
                ["SCENIC EXPERIENCES", story.scenic_experiences],
                ["LOCAL FOOD AND CULTURE", story.local_food_and_culture],
                ["SUGGESTED STOPS", story.suggested_stops]
            ].forEach(([heading, items]) => {
                lines.push("", heading);
                lines.push(...(items.length ? items.map(item => `• ${item}`) : ["No recommendations recorded."]));
            });
            lines.push("", "CLOSING", story.closing_paragraph, "", story.source_note);
            return lines.join("\n");
        };

        const renderStory = data => {
            const story = data.story;
            if (!story || !Array.isArray(story.day_wise_narrative)) {
                throw new Error("The generated story was incomplete. Please try again.");
            }

            const selected = itineraries.get(String(data.itinerary_id));
            title.textContent = selected
                ? `${selected.starting_city} to ${selected.destination}`
                : "Your travel journal";
            provider.textContent = data.provider === "local"
                ? "Created with the local story generator"
                : `Created with ${data.provider === "gemini" ? "Gemini" : "OpenAI"}`;
            sourceNote.textContent = story.source_note || "";
            content.textContent = "";
            appendStorySection("Journey introduction", [story.journey_introduction], false);

            const daySection = document.createElement("section");
            const dayHeading = document.createElement("h4");
            dayHeading.textContent = "Day-wise travel narrative";
            daySection.appendChild(dayHeading);
            story.day_wise_narrative.forEach(day => {
                const article = document.createElement("article");
                const dayTitle = document.createElement("h5");
                const narrative = document.createElement("p");
                dayTitle.textContent = `Day ${day.day} · ${day.title}`;
                narrative.textContent = day.narrative;
                article.append(dayTitle, narrative);
                daySection.appendChild(article);
            });
            content.appendChild(daySection);

            appendStorySection(
                "Interesting places from your itinerary",
                story.interesting_places_along_route,
                true
            );
            appendStorySection("Scenic experiences", story.scenic_experiences, true);
            appendStorySection("Local food and culture", story.local_food_and_culture, true);
            appendStorySection("Suggested stops", story.suggested_stops, true);
            appendStorySection("Travel memories and closing", [story.closing_paragraph], false);
            currentStoryText = storyAsText(story);
            actions.hidden = false;
            results.hidden = false;
        };

        itinerarySelect.addEventListener("change", () => {
            const itinerary = itineraries.get(itinerarySelect.value);
            originInput.value = itinerary ? itinerary.starting_city : "";
            destinationInput.value = itinerary ? itinerary.destination : "";
            durationInput.value = itinerary ? `${itinerary.days} day(s)` : "";
            results.hidden = true;
            setStatus(
                itinerary
                    ? "Itinerary selected. Generate a story from its saved days, activities and recommendations."
                    : "Choose a saved itinerary to begin.",
                false
            );
        });

        routeStoryForm.addEventListener("submit", async event => {
            event.preventDefault();
            if (!routeStoryForm.reportValidity()) {
                return;
            }
            submitButton.disabled = true;
            submitButton.classList.add("is-loading");
            submitButton.textContent = "Writing your story…";
            routeStoryForm.setAttribute("aria-busy", "true");
            results.hidden = true;
            actions.hidden = true;
            setStatus("Shaping your itinerary into a travel journal…", false);

            try {
                const response = await fetch(routeStoryForm.action, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ itinerary_id: itinerarySelect.value })
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to create a story.");
                }
                let data;
                try {
                    data = await response.json();
                } catch (error) {
                    throw new Error("The server returned an unreadable story response.");
                }
                if (!response.ok) {
                    throw new Error(data.error || "RouteStory could not create this story.");
                }
                renderStory(data);
                setStatus(
                    data.used_fallback
                        ? "Your story is ready using the local generator."
                        : "Your story is ready.",
                    false
                );
                results.scrollIntoView({ behavior: "smooth", block: "start" });
            } catch (error) {
                setStatus(error.message || "RouteStory is unavailable. Please try again.", true);
            } finally {
                submitButton.disabled = false;
                submitButton.classList.remove("is-loading");
                submitButton.textContent = "Generate Route Story ↗";
                routeStoryForm.removeAttribute("aria-busy");
            }
        });

        const copyStoryToClipboard = async () => {
            if (navigator.clipboard && window.isSecureContext) {
                try {
                    await navigator.clipboard.writeText(currentStoryText);
                    return;
                } catch (error) {
                    // Fall back to selection-based copying when clipboard permission is unavailable.
                }
            }

            const temporary = document.createElement("textarea");
            temporary.value = currentStoryText;
            temporary.setAttribute("readonly", "");
            temporary.style.position = "fixed";
            temporary.style.opacity = "0";
            document.body.appendChild(temporary);
            try {
                temporary.select();
                if (!document.execCommand("copy")) {
                    throw new Error("Clipboard access is unavailable in this browser.");
                }
            } finally {
                temporary.remove();
            }
        };

        copyButton.addEventListener("click", async () => {
            try {
                await copyStoryToClipboard();
                setStatus("Story copied to your clipboard.", false);
            } catch (error) {
                setStatus(error.message || "The story could not be copied.", true);
            }
        });

        downloadButton.addEventListener("click", () => {
            const blob = new Blob([currentStoryText], { type: "text/plain;charset=utf-8" });
            const downloadUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            const filename = (destinationInput.value || "trip")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "");
            link.href = downloadUrl;
            link.download = `${filename || "trip"}-route-story.txt`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
            setStatus("Your travel story was downloaded as a text file.", false);
        });

        const loadItineraries = async () => {
            const response = await fetch("/api/journey/itineraries", {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            if (response.redirected) {
                throw new Error("Your session may have expired.");
            }
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Saved itineraries could not be loaded.");
            }
            data.itineraries.forEach(itinerary => {
                const key = String(itinerary.id);
                itineraries.set(key, itinerary);
                const option = document.createElement("option");
                option.value = key;
                option.textContent =
                    `${itinerary.destination} · ${itinerary.starting_city} · ${itinerary.days} day(s)`;
                itinerarySelect.appendChild(option);
            });
            setStatus(
                data.itineraries.length
                    ? "Choose a saved itinerary to begin."
                    : "Save an itinerary with TripMind first, then return here to create its story.",
                false
            );
        };

        loadItineraries().catch(error => {
            setStatus(error.message || "Saved itineraries could not be loaded.", true);
        });
    }

    // SmartBudget AI planning and expense tracking
    const smartBudgetForm = document.getElementById("smartBudgetForm");

    if (smartBudgetForm) {
        const currency = new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 0
        });
        const status = document.getElementById("smartBudgetStatus");
        const estimateButton = document.getElementById("smartBudgetEstimateButton");
        const results = document.getElementById("smartBudgetResults");
        const saveButton = document.getElementById("smartBudgetSaveButton");
        const planSelect = document.getElementById("smartBudgetPlanSelect");
        const loadButton = document.getElementById("smartBudgetLoadButton");
        const plansStatus = document.getElementById("smartBudgetPlansStatus");
        const tracker = document.getElementById("smartBudgetTracker");
        const expenseForm = document.getElementById("smartBudgetExpenseForm");
        const expenseStatus = document.getElementById("smartBudgetExpenseStatus");
        const expenseList = document.getElementById("smartBudgetExpenseList");
        const expenseSubmit = document.getElementById("smartBudgetExpenseSubmit");
        const expenseCancel = document.getElementById("smartBudgetExpenseCancel");
        const adviceButton = document.getElementById("smartBudgetAdviceButton");
        const adviceStatus = document.getElementById("smartBudgetAdviceStatus");
        const adviceList = document.getElementById("smartBudgetAdviceList");
        let currentPlanId = null;
        let currentEstimate = null;
        let currentExpenses = [];

        const readApiResponse = async (response, fallback) => {
            if (response.redirected) {
                throw new Error("Your session may have expired. Sign in again to manage your budget.");
            }
            const data = await response.json();
            if (!response.ok) {
                const fieldErrors = data.field_errors
                    ? Object.values(data.field_errors).join(" ")
                    : "";
                throw new Error([data.error || fallback, fieldErrors].filter(Boolean).join(" "));
            }
            return data;
        };

        const renderBudgetChart = (estimate, actualByCategory) => {
            const chart = document.getElementById("smartBudgetChart");
            chart.textContent = "";
            const maximum = Math.max(
                1,
                ...estimate.category_estimates.map(item => Math.max(
                    item.estimated_inr,
                    actualByCategory[item.category] || 0
                ))
            );

            estimate.category_estimates.forEach(item => {
                const row = document.createElement("div");
                const heading = document.createElement("div");
                const label = document.createElement("strong");
                const totals = document.createElement("span");
                const bars = document.createElement("div");
                const estimatedBar = document.createElement("div");
                const actualBar = document.createElement("div");
                const actualValue = actualByCategory[item.category] || 0;

                row.className = "smartbudget-chart-row";
                row.setAttribute("role", "group");
                row.setAttribute("aria-label", `${item.label}: estimated ${currency.format(item.estimated_inr)}, actual ${currency.format(actualValue)}`);
                heading.className = "smartbudget-chart-row-heading";
                label.textContent = item.label;
                totals.textContent = `Est. ${currency.format(item.estimated_inr)} · Actual ${currency.format(actualValue)}`;
                bars.className = "smartbudget-bars";
                estimatedBar.className = "smartbudget-bar smartbudget-bar-estimate";
                estimatedBar.style.width = `${Math.max(0, item.estimated_inr / maximum * 100)}%`;
                actualBar.className = "smartbudget-bar smartbudget-bar-actual";
                actualBar.style.width = `${Math.max(0, actualValue / maximum * 100)}%`;
                bars.setAttribute("aria-hidden", "true");
                bars.appendChild(estimatedBar);
                bars.appendChild(actualBar);
                heading.appendChild(label);
                heading.appendChild(totals);
                row.appendChild(heading);
                row.appendChild(bars);
                chart.appendChild(row);
            });
        };

        const renderEstimate = (estimate, actualByCategory) => {
            currentEstimate = estimate;
            document.getElementById("smartBudgetTotal").textContent =
                currency.format(estimate.total_estimated_cost_inr);
            document.getElementById("smartBudgetPerPerson").textContent =
                currency.format(estimate.per_person_cost_inr);
            document.getElementById("smartBudgetDaily").textContent =
                currency.format(estimate.daily_estimated_spend_inr);
            document.getElementById("smartBudgetRemaining").textContent =
                currency.format(estimate.remaining_budget_inr);
            document.getElementById("smartBudgetAssumption").textContent =
                `${estimate.assumption_note} Style benchmark: ` +
                `${currency.format(estimate.daily_benchmark_per_person_inr)} per traveller per day.`;
            renderBudgetChart(estimate, actualByCategory || {});
            results.hidden = false;
        };

        const renderExpenseList = expenses => {
            currentExpenses = expenses;
            expenseList.textContent = "";
            if (!expenses.length) {
                const empty = document.createElement("li");
                empty.className = "smartbudget-expense-empty";
                empty.textContent = "No expenses recorded for this plan yet.";
                expenseList.appendChild(empty);
                return;
            }

            expenses.forEach(expense => {
                const item = document.createElement("li");
                const details = document.createElement("div");
                const title = document.createElement("strong");
                const meta = document.createElement("span");
                const amount = document.createElement("strong");
                const actions = document.createElement("div");
                const edit = document.createElement("button");
                const remove = document.createElement("button");
                const categoryLabel = currentEstimate.category_estimates
                    .find(category => category.category === expense.category);

                item.className = "smartbudget-expense-item";
                item.dataset.expenseId = expense.id;
                details.className = "smartbudget-expense-details";
                title.textContent = expense.description;
                meta.textContent = `${categoryLabel ? categoryLabel.label : "Expense"} · ${expense.expense_date}`;
                amount.textContent = currency.format(expense.amount_inr);
                actions.className = "smartbudget-expense-item-actions";
                edit.type = "button";
                edit.dataset.action = "edit";
                edit.textContent = "Edit";
                remove.type = "button";
                remove.dataset.action = "delete";
                remove.textContent = "Delete";
                details.appendChild(title);
                details.appendChild(meta);
                actions.appendChild(edit);
                actions.appendChild(remove);
                item.appendChild(details);
                item.appendChild(amount);
                item.appendChild(actions);
                expenseList.appendChild(item);
            });
        };

        const renderPlan = plan => {
            currentPlanId = plan.id;
            smartBudgetForm.elements.destination.value = plan.destination;
            smartBudgetForm.elements.days.value = plan.days;
            smartBudgetForm.elements.travellers.value = plan.travellers;
            smartBudgetForm.elements.budget_inr.value = plan.budget_inr;
            smartBudgetForm.elements.travel_style.value = plan.travel_style;
            renderEstimate(plan.estimate, plan.actual_by_category);
            tracker.hidden = false;
            saveButton.disabled = true;
            document.getElementById("smartBudgetActualSpent").textContent =
                currency.format(plan.actual_total_inr);
            document.getElementById("smartBudgetActualRemaining").textContent =
                currency.format(plan.actual_remaining_budget_inr);
            renderExpenseList(plan.expenses);
            document.getElementById("smartBudgetAdviceList").textContent = "";
            adviceStatus.textContent = "";
            if (planSelect.value !== String(plan.id)) {
                planSelect.value = String(plan.id);
            }
            expenseStatus.textContent = `Tracking expenses for ${plan.destination}.`;
            results.scrollIntoView({ behavior: "smooth", block: "start" });
        };

        const loadBudgetPlan = async planId => {
            if (!planId) {
                plansStatus.textContent = "Choose a saved plan to load.";
                return;
            }
            currentPlanId = null;
            currentEstimate = null;
            tracker.hidden = true;
            results.hidden = true;
            saveButton.disabled = true;
            loadButton.disabled = true;
            plansStatus.classList.remove("is-error");
            plansStatus.textContent = "Loading your saved plan…";
            try {
                const response = await fetch(`/api/smart-budget/plans/${encodeURIComponent(planId)}`, {
                    credentials: "same-origin",
                    headers: { "Accept": "application/json" }
                });
                const data = await readApiResponse(response, "Could not load this budget plan.");
                renderPlan(data.plan);
                plansStatus.textContent = `Loaded your plan for ${data.plan.destination}.`;
            } catch (error) {
                plansStatus.textContent = error.message || "Could not load this budget plan.";
            } finally {
                loadButton.disabled = false;
            }
        };

        const refreshCurrentPlan = async () => {
            if (!currentPlanId) {
                return;
            }
            const response = await fetch(`/api/smart-budget/plans/${encodeURIComponent(currentPlanId)}`, {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            const data = await readApiResponse(response, "Could not refresh this budget plan.");
            renderPlan(data.plan);
        };

        const refreshSavedPlans = async () => {
            const response = await fetch("/api/smart-budget/plans", {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            const data = await readApiResponse(response, "Could not load your saved budget plans.");
            const selectedId = planSelect.value;
            planSelect.textContent = "";
            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "Choose a saved plan";
            planSelect.appendChild(placeholder);

            data.plans.forEach(plan => {
                const option = document.createElement("option");
                option.value = plan.id;
                option.textContent =
                    `${plan.destination} · ${plan.days} days · ${plan.created_at.slice(0, 10)}`;
                planSelect.appendChild(option);
            });

            if (selectedId && data.plans.some(plan => String(plan.id) === selectedId)) {
                planSelect.value = selectedId;
            }
            loadButton.disabled = data.plans.length === 0 || !planSelect.value;
            plansStatus.textContent = data.plans.length
                ? `${data.plans.length} saved budget plan(s) are available to your account.`
                : "No saved plans yet. Create an estimate and save it to start tracking expenses.";
        };

        const resetExpenseEditor = () => {
            expenseForm.reset();
            document.getElementById("smartBudgetExpenseId").value = "";
            expenseSubmit.textContent = "Add expense ↗";
            expenseCancel.hidden = true;
        };

        smartBudgetForm.addEventListener("submit", async event => {
            event.preventDefault();
            estimateButton.disabled = true;
            smartBudgetForm.setAttribute("aria-busy", "true");
            status.classList.remove("is-error");
            status.textContent = "Calculating an approximate planning budget…";
            tracker.hidden = true;
            currentPlanId = null;
            currentEstimate = null;
            results.hidden = true;
            planSelect.value = "";
            loadButton.disabled = true;
            saveButton.disabled = true;
            document.getElementById("smartBudgetAdviceList").textContent = "";

            try {
                const payload = Object.fromEntries(new FormData(smartBudgetForm).entries());
                const response = await fetch(smartBudgetForm.action, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });
                const data = await readApiResponse(response, "Could not estimate this trip budget.");
                renderEstimate(data.estimate);
                saveButton.disabled = false;
                status.textContent = "Estimate ready. Save this plan to start tracking actual expenses.";
            } catch (error) {
                status.textContent = error.message || "Could not estimate this trip budget.";
                status.classList.add("is-error");
            } finally {
                estimateButton.disabled = false;
                smartBudgetForm.removeAttribute("aria-busy");
            }
        });

        saveButton.addEventListener("click", async () => {
            if (!currentEstimate) {
                return;
            }
            saveButton.disabled = true;
            status.classList.remove("is-error");
            status.textContent = "Saving your budget plan…";
            try {
                const payload = Object.fromEntries(new FormData(smartBudgetForm).entries());
                const response = await fetch("/api/smart-budget/plans", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });
                const data = await readApiResponse(response, "Could not save your budget plan.");
                renderPlan(data.plan);
                status.textContent = "Budget plan saved. You can now track expenses against it.";
                try {
                    await refreshSavedPlans();
                    planSelect.value = String(data.plan.id);
                } catch (error) {
                    plansStatus.textContent =
                        `Plan saved, but the saved-plan list could not refresh: ${error.message}`;
                    plansStatus.classList.add("is-error");
                }
                if (refreshJourneySummary) {
                    try {
                        await refreshJourneySummary();
                    } catch (error) {
                        plansStatus.textContent =
                            `Plan saved, but My Journey could not refresh: ${error.message}`;
                        plansStatus.classList.add("is-error");
                    }
                }
            } catch (error) {
                status.textContent = error.message || "Could not save your budget plan.";
                status.classList.add("is-error");
                if (!currentPlanId) {
                    saveButton.disabled = false;
                }
            }
        });

        planSelect.addEventListener("change", () => {
            loadButton.disabled = !planSelect.value;
        });
        loadButton.addEventListener("click", () => loadBudgetPlan(planSelect.value));

        expenseForm.addEventListener("submit", async event => {
            event.preventDefault();
            if (!currentPlanId) {
                expenseStatus.textContent = "Save or load a budget plan before adding expenses.";
                expenseStatus.classList.add("is-error");
                return;
            }

            const formValues = Object.fromEntries(new FormData(expenseForm).entries());
            const expenseId = formValues.expense_id;
            delete formValues.expense_id;
            if (!expenseId) {
                formValues.plan_id = currentPlanId;
            }
            expenseSubmit.disabled = true;
            expenseStatus.classList.remove("is-error");
            expenseStatus.textContent = expenseId ? "Updating expense…" : "Adding expense…";
            try {
                const response = await fetch(
                    expenseId
                        ? `/api/smart-budget/expenses/${encodeURIComponent(expenseId)}`
                        : "/api/smart-budget/expenses",
                    {
                        method: expenseId ? "PUT" : "POST",
                        credentials: "same-origin",
                        headers: {
                            "Accept": "application/json",
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(formValues)
                    }
                );
                await readApiResponse(response, "Could not save this expense.");
                resetExpenseEditor();
                try {
                    await refreshCurrentPlan();
                } catch (error) {
                    expenseStatus.textContent =
                        `Expense saved, but totals could not refresh: ${error.message}`;
                    expenseStatus.classList.add("is-error");
                    return;
                }
                if (refreshJourneySummary) {
                    try {
                        await refreshJourneySummary();
                    } catch (error) {
                        expenseStatus.textContent =
                            `Expense saved, but My Journey insights could not refresh: ${error.message}`;
                        expenseStatus.classList.add("is-error");
                        return;
                    }
                }
                expenseStatus.textContent = expenseId ? "Expense updated." : "Expense added.";
            } catch (error) {
                expenseStatus.textContent = error.message || "Could not save this expense.";
                expenseStatus.classList.add("is-error");
            } finally {
                expenseSubmit.disabled = false;
            }
        });

        expenseCancel.addEventListener("click", () => {
            resetExpenseEditor();
            expenseStatus.textContent = "Expense editing cancelled.";
        });

        expenseList.addEventListener("click", async event => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const expenseId = button.closest("[data-expense-id]").dataset.expenseId;
            const expense = currentExpenses.find(item => String(item.id) === expenseId);
            if (!expense) {
                return;
            }

            if (button.dataset.action === "edit") {
                expenseForm.elements.category.value = expense.category;
                expenseForm.elements.amount_inr.value = expense.amount_inr;
                expenseForm.elements.expense_date.value = expense.expense_date;
                expenseForm.elements.description.value = expense.description;
                document.getElementById("smartBudgetExpenseId").value = expense.id;
                expenseSubmit.textContent = "Update expense ↗";
                expenseCancel.hidden = false;
                expenseStatus.textContent = `Editing “${expense.description}”.`;
                expenseForm.scrollIntoView({ behavior: "smooth", block: "center" });
                expenseForm.elements.category.focus({ preventScroll: true });
                return;
            }

            if (button.dataset.action === "delete") {
                button.disabled = true;
                expenseStatus.classList.remove("is-error");
                expenseStatus.textContent = "Deleting expense…";
                try {
                    const response = await fetch(
                        `/api/smart-budget/expenses/${encodeURIComponent(expense.id)}`,
                        {
                            method: "DELETE",
                            credentials: "same-origin",
                            headers: { "Accept": "application/json" }
                        }
                    );
                    await readApiResponse(response, "Could not delete this expense.");
                    if (document.getElementById("smartBudgetExpenseId").value === String(expense.id)) {
                        resetExpenseEditor();
                    }
                    try {
                        await refreshCurrentPlan();
                    } catch (error) {
                        expenseStatus.textContent =
                            `Expense deleted, but totals could not refresh: ${error.message}`;
                        expenseStatus.classList.add("is-error");
                        return;
                    }
                    if (refreshJourneySummary) {
                        try {
                            await refreshJourneySummary();
                        } catch (error) {
                            expenseStatus.textContent =
                                `Expense deleted, but My Journey insights could not refresh: ${error.message}`;
                            expenseStatus.classList.add("is-error");
                            return;
                        }
                    }
                    expenseStatus.textContent = "Expense deleted.";
                } catch (error) {
                    expenseStatus.textContent = error.message || "Could not delete this expense.";
                    expenseStatus.classList.add("is-error");
                    button.disabled = false;
                }
            }
        });

        adviceButton.addEventListener("click", async () => {
            if (!currentPlanId) {
                adviceStatus.textContent = "Load a saved budget plan to request advice.";
                return;
            }
            adviceButton.disabled = true;
            adviceStatus.classList.remove("is-error");
            adviceStatus.textContent = "SmartBudget AI is reviewing your plan…";
            adviceList.textContent = "";
            try {
                const response = await fetch("/api/smart-budget/advice", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ plan_id: currentPlanId })
                });
                const data = await readApiResponse(response, "Could not get budget advice.");
                data.advice.forEach(suggestion => {
                    const item = document.createElement("li");
                    item.textContent = suggestion;
                    adviceList.appendChild(item);
                });
                adviceStatus.textContent = data.disclaimer;
            } catch (error) {
                adviceStatus.textContent = error.message || "SmartBudget AI is unavailable right now.";
                adviceStatus.classList.add("is-error");
            } finally {
                adviceButton.disabled = false;
            }
        });

        refreshSavedPlans().catch(error => {
            plansStatus.textContent = error.message || "Could not load your saved budget plans.";
            plansStatus.classList.add("is-error");
        });
    }

    // Explore360 destination discovery
    const exploreSearchForm = document.getElementById("explore360SearchForm");

    if (exploreSearchForm) {
        const seedData = document.getElementById("explore360SeedData");
        const mapStatus = document.getElementById("explore360MapStatus");
        const status = document.getElementById("explore360Status");
        const cards = document.getElementById("explore360Cards");
        const favoritesGrid = document.getElementById("explore360Favorites");
        const favoritesStatus = document.getElementById("explore360FavoritesStatus");
        const categoryButtons = Array.from(
            document.querySelectorAll(".explore360-category")
        );
        const categoryLabels = new Map(
            categoryButtons
                .filter(button => button.dataset.category !== "all")
                .map(button => [button.dataset.category, button.textContent.trim()])
        );
        const curatedDestinations = JSON.parse(seedData.textContent);
        const favoritesEndpoint = "/api/destinations/favorites";
        const markers = new Map();
        const favoriteIds = new Set();
        let favorites = [];
        let visibleDestinations = curatedDestinations;
        let selectedDestination = null;
        let map = null;
        let markerLayer = null;

        const destinationCategory = destination =>
            categoryLabels.get(destination.category) ||
            (destination.category === "search" ? "OpenStreetMap result" : "Curated idea");

        const setMapMessage = message => {
            mapStatus.textContent = message;
        };

        const setSelectedDestination = (destination, centerMap) => {
            selectedDestination = destination;
            document.getElementById("explore360EmptyDetail").hidden = true;
            document.getElementById("explore360Detail").hidden = false;
            document.getElementById("explore360DetailCategory").textContent =
                destinationCategory(destination).toUpperCase();
            document.getElementById("explore360DetailName").textContent = destination.name;
            document.getElementById("explore360DetailLocation").textContent = destination.location;
            document.getElementById("explore360DetailDescription").textContent =
                destination.description || "Place details from OpenStreetMap.";

            const favoriteButton = document.getElementById("explore360FavoriteButton");
            const isFavorite = favoriteIds.has(destination.place_id);
            favoriteButton.textContent = isFavorite ? "Remove saved place" : "Save destination";
            favoriteButton.setAttribute("aria-pressed", isFavorite ? "true" : "false");

            if (map && centerMap) {
                map.setView([destination.lat, destination.lon], Math.max(map.getZoom(), 8), {
                    animate: true
                });
                const marker = markers.get(destination.place_id);
                if (marker) {
                    marker.openPopup();
                }
            }
        };

        const createPopup = destination => {
            const container = document.createElement("div");
            const name = document.createElement("strong");
            const location = document.createElement("p");
            name.textContent = destination.name;
            location.textContent = destination.location;
            container.appendChild(name);
            container.appendChild(location);
            return container;
        };

        const renderMarkers = () => {
            if (!map || !markerLayer) {
                return;
            }

            markerLayer.clearLayers();
            markers.clear();
            const places = new Map();
            [...visibleDestinations, ...favorites].forEach(destination => {
                if (
                    destination.place_id &&
                    Number.isFinite(Number(destination.lat)) &&
                    Number.isFinite(Number(destination.lon))
                ) {
                    places.set(destination.place_id, destination);
                }
            });

            const bounds = [];
            places.forEach(destination => {
                const marker = L.marker(
                    [Number(destination.lat), Number(destination.lon)],
                    {
                        icon: L.divIcon({
                            className: "explore360-marker-wrap",
                            html: '<span class="explore360-marker-pin"></span>',
                            iconSize: [24, 30],
                            iconAnchor: [12, 27]
                        })
                    }
                ).addTo(markerLayer);

                marker.bindPopup(createPopup(destination));
                marker.on("click", () => setSelectedDestination(destination, false));
                markers.set(destination.place_id, marker);
                bounds.push([Number(destination.lat), Number(destination.lon)]);
            });

            if (bounds.length > 1) {
                map.fitBounds(bounds, { padding: [30, 30], maxZoom: 8 });
            } else if (bounds.length === 1) {
                map.setView(bounds[0], 8);
            }
        };

        const createDestinationCard = destination => {
            const card = document.createElement("article");
            const imageFrame = document.createElement("div");
            const category = document.createElement("span");
            const content = document.createElement("div");
            const title = document.createElement("h4");
            const location = document.createElement("p");
            const description = document.createElement("p");
            const actions = document.createElement("div");
            const viewButton = document.createElement("button");
            const favoriteButton = document.createElement("button");
            const isFavorite = favoriteIds.has(destination.place_id);

            card.className = "explore360-card";
            imageFrame.className = "explore360-card-image";
            if (destination.image_url) {
                const image = document.createElement("img");
                image.src = destination.image_url;
                image.alt = destination.name;
                image.loading = "lazy";
                image.addEventListener("error", () => {
                    imageFrame.classList.add("is-placeholder");
                    image.remove();
                }, { once: true });
                imageFrame.appendChild(image);
            } else {
                imageFrame.classList.add("is-placeholder");
                const source = document.createElement("span");
                source.textContent = "OPENSTREETMAP PLACE";
                imageFrame.appendChild(source);
            }

            category.className = "explore360-card-category";
            category.textContent = destinationCategory(destination);
            content.className = "explore360-card-content";
            title.textContent = destination.name;
            location.className = "explore360-card-location";
            location.textContent = destination.location;
            description.textContent = destination.description || "Place details from OpenStreetMap.";
            actions.className = "explore360-card-actions";

            viewButton.type = "button";
            viewButton.className = "explore360-view-button";
            viewButton.dataset.action = "view";
            viewButton.dataset.placeId = destination.place_id;
            viewButton.textContent = "View on map ↗";

            favoriteButton.type = "button";
            favoriteButton.className = "explore360-save-button";
            favoriteButton.dataset.action = "favorite";
            favoriteButton.dataset.placeId = destination.place_id;
            favoriteButton.textContent = isFavorite ? "Remove saved" : "Save place";
            favoriteButton.setAttribute("aria-pressed", isFavorite ? "true" : "false");

            actions.appendChild(viewButton);
            actions.appendChild(favoriteButton);
            content.appendChild(category);
            content.appendChild(title);
            content.appendChild(location);
            content.appendChild(description);
            content.appendChild(actions);
            card.appendChild(imageFrame);
            card.appendChild(content);
            return card;
        };

        const renderCards = () => {
            cards.textContent = "";
            if (!visibleDestinations.length) {
                const empty = document.createElement("p");
                empty.className = "explore360-empty";
                empty.textContent = "No places matched this search. Try another city or browse the curated ideas.";
                cards.appendChild(empty);
            } else {
                visibleDestinations.forEach(destination => {
                    cards.appendChild(createDestinationCard(destination));
                });
            }

            document.getElementById("explore360ResultsCount").textContent =
                "{} places".replace("{}", visibleDestinations.length);
        };

        const renderFavorites = () => {
            favoriteIds.clear();
            favorites.forEach(destination => favoriteIds.add(destination.place_id));
            favoritesGrid.textContent = "";

            if (!favorites.length) {
                const empty = document.createElement("p");
                empty.className = "explore360-empty";
                empty.textContent = "Your saved destinations will appear here.";
                favoritesGrid.appendChild(empty);
                return;
            }

            favorites.forEach(destination => {
                favoritesGrid.appendChild(createDestinationCard(destination));
            });
        };

        const updateDestinationViews = () => {
            renderCards();
            renderFavorites();
            renderMarkers();
            if (selectedDestination) {
                setSelectedDestination(
                    selectedDestination,
                    false
                );
            }
        };

        const getDestinationById = placeId =>
            [...visibleDestinations, ...favorites, ...curatedDestinations]
                .find(destination => destination.place_id === placeId);

        const toggleFavorite = async destination => {
            const isFavorite = favoriteIds.has(destination.place_id);
            const url = isFavorite
                ? `${favoritesEndpoint}/${encodeURIComponent(destination.place_id)}`
                : favoritesEndpoint;
            const options = isFavorite
                ? { method: "DELETE", credentials: "same-origin", headers: { "Accept": "application/json" } }
                : {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ destination })
                };

            favoritesStatus.textContent = isFavorite ? "Removing saved place…" : "Saving destination…";
            try {
                const response = await fetch(url, options);
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to manage saved places.");
                }
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error || "Could not update your saved destinations.");
                }

                favorites = isFavorite
                    ? favorites.filter(item => item.place_id !== destination.place_id)
                    : [
                        data.favorite,
                        ...favorites.filter(item => item.place_id !== destination.place_id)
                    ];
                favoritesStatus.textContent = isFavorite
                    ? "Destination removed from your saved places."
                    : "Destination saved to your account.";
                updateDestinationViews();
                document.dispatchEvent(new Event("tripverse:favorites-updated"));
            } catch (error) {
                favoritesStatus.textContent = error.message || "Saved places are unavailable right now.";
            }
        };

        const handleDestinationAction = event => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const destination = getDestinationById(button.dataset.placeId);
            if (!destination) {
                return;
            }
            if (button.dataset.action === "favorite") {
                toggleFavorite(destination);
            } else if (button.dataset.action === "view") {
                setSelectedDestination(destination, true);
                document.getElementById("explore360Detail").scrollIntoView({
                    behavior: "smooth",
                    block: "nearest"
                });
            }
        };

        if (typeof L !== "undefined") {
            try {
                map = L.map("explore360Map", {
                    scrollWheelZoom: false
                }).setView([23.5, 78.5], 5);
                markerLayer = L.layerGroup().addTo(map);
                const tiles = L.tileLayer(
                    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                    {
                        maxZoom: 19,
                        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
                    }
                ).addTo(map);
                let tilesUnavailable = false;
                tiles.on("tileerror", () => {
                    tilesUnavailable = true;
                    setMapMessage("Map tiles are unavailable offline. Destination cards and search are still available.");
                });
                tiles.on("load", () => {
                    if (!tilesUnavailable) {
                        setMapMessage("Map data © OpenStreetMap contributors.");
                    }
                });
                setMapMessage("Loading OpenStreetMap…");
            } catch (error) {
                console.error("Explore360 map initialization failed.", error);
                setMapMessage("The interactive map could not initialize. Browse the destination cards below.");
            }
        } else {
            setMapMessage("The map library did not load. Browse the destination cards or try again later.");
        }

        categoryButtons.forEach(button => {
            button.addEventListener("click", () => {
                categoryButtons.forEach(item => {
                    const active = item === button;
                    item.classList.toggle("is-active", active);
                    item.setAttribute("aria-pressed", active ? "true" : "false");
                });

                const category = button.dataset.category;
                visibleDestinations = category === "all"
                    ? curatedDestinations
                    : curatedDestinations.filter(item => item.category === category);
                document.getElementById("explore360ResultsKicker").textContent =
                    category === "all" ? "THE EDITOR'S SHORTLIST" : destinationCategory({ category }).toUpperCase();
                document.getElementById("explore360ResultsTitle").textContent =
                    category === "all" ? "Places worth a closer look." : `Ideas for ${destinationCategory({ category }).toLowerCase()}.`;
                status.textContent =
                    "Curated ideas are editorial starting points, not live search results or availability listings.";
                renderCards();
                renderMarkers();
            });
        });

        exploreSearchForm.addEventListener("submit", async event => {
            event.preventDefault();
            const query = document.getElementById("explore360Query").value.trim();
            const searchButton = document.getElementById("explore360SearchButton");
            if (query.length < 2) {
                status.textContent = "Enter at least two characters to search OpenStreetMap.";
                return;
            }

            searchButton.disabled = true;
            status.textContent = "Searching OpenStreetMap place data…";
            try {
                const searchUrl = new URL(exploreSearchForm.action, window.location.origin);
                searchUrl.searchParams.set("q", query);
                const response = await fetch(searchUrl, {
                    credentials: "same-origin",
                    headers: { "Accept": "application/json" }
                });
                if (response.redirected) {
                    throw new Error("Your session may have expired. Sign in again to search destinations.");
                }
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error || "OpenStreetMap search could not be completed.");
                }

                visibleDestinations = data.results;
                categoryButtons.forEach(button => {
                    const active = button.dataset.category === "all";
                    button.classList.toggle("is-active", active);
                    button.setAttribute("aria-pressed", active ? "true" : "false");
                });
                document.getElementById("explore360ResultsKicker").textContent =
                    "OPENSTREETMAP PLACE SEARCH";
                document.getElementById("explore360ResultsTitle").textContent =
                    `Places matching “${query}”.`;
                status.textContent = data.results.length
                    ? `${data.results.length} place results from OpenStreetMap. No live availability or travel conditions are included.`
                    : "No OpenStreetMap places matched. Try a nearby city or browse the curated ideas.";
                renderCards();
                renderMarkers();
            } catch (error) {
                status.textContent = error.message || "Destination search is unavailable. Try again shortly.";
            } finally {
                searchButton.disabled = false;
            }
        });

        cards.addEventListener("click", handleDestinationAction);
        favoritesGrid.addEventListener("click", handleDestinationAction);
        document.getElementById("explore360FavoriteButton").addEventListener("click", () => {
            if (selectedDestination) {
                toggleFavorite(selectedDestination);
            }
        });
        document.getElementById("explore360PlanButton").addEventListener("click", () => {
            if (!selectedDestination) {
                return;
            }
            const plannerDestination = tripPlannerForm
                ? tripPlannerForm.querySelector('input[name="destination"]')
                : null;
            if (plannerDestination) {
                plannerDestination.value = selectedDestination.name;
            }
            document.getElementById("tripmind").scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
            if (plannerDestination) {
                plannerDestination.focus({ preventScroll: true });
            }
        });

        renderCards();
        renderFavorites();
        renderMarkers();
        fetch(favoritesEndpoint, {
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        }).then(async response => {
            if (response.redirected) {
                throw new Error("Your session may have expired. Sign in again to load saved destinations.");
            }
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Could not load saved destinations.");
            }
            favorites = data.favorites;
            favoritesStatus.textContent = favorites.length
                ? `${favorites.length} saved destination(s).`
                : "Save a place to keep it here.";
            updateDestinationViews();
        }).catch(error => {
            favoritesStatus.textContent = error.message || "Saved destinations could not be loaded.";
        });
    }

    // My Journey account space
    const journeySection = document.getElementById("myjourney");
    if (journeySection) {
        const journeyStatus = document.getElementById("journeyStatus");
        const profileForm = document.getElementById("journeyProfileForm");
        const profileStatus = document.getElementById("journeyProfileStatus");
        const profileSave = document.getElementById("journeyProfileSave");
        const tripForm = document.getElementById("journeyTripForm");
        const tripStatus = document.getElementById("journeyTripStatus");
        const tripSave = document.getElementById("journeyTripSave");
        const tripCancel = document.getElementById("journeyTripCancel");
        const tripsGrid = document.getElementById("journeyTrips");
        const favoritesGrid = document.getElementById("journeySavedPlaces");
        const itinerariesGrid = document.getElementById("journeyItineraries");
        const historyList = document.getElementById("journeyHistory");
        const itineraryDetail = document.getElementById("journeyItineraryDetail");
        const currency = new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 0
        });

        const journeyRequest = async (url, options = {}) => {
            const response = await fetch(url, {
                ...options,
                credentials: "same-origin",
                headers: { "Accept": "application/json", ...(options.headers || {}) }
            });
            if (response.redirected) {
                throw new Error("Your session may have expired. Sign in again to open My Journey.");
            }
            const data = await response.json();
            if (!response.ok) {
                const fieldErrors = data.field_errors
                    ? Object.values(data.field_errors).join(" ")
                    : "";
                throw new Error([data.error || "My Journey could not complete that request.", fieldErrors]
                    .filter(Boolean).join(" "));
            }
            return data;
        };

        const createJourneyButton = (text, action, id) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = text;
            button.dataset.action = action;
            if (id !== undefined) {
                button.dataset.id = id;
            }
            return button;
        };

        const addJourneyCardImage = (card, imageUrl, alt) => {
            if (!imageUrl) {
                return;
            }
            const image = document.createElement("img");
            image.className = "journey-card-image";
            image.src = imageUrl;
            image.alt = alt;
            image.loading = "lazy";
            image.referrerPolicy = "no-referrer";
            card.appendChild(image);
        };

        const plannerForm = document.getElementById("tripPlannerForm");
        const useTripMind = (trip, interests) => {
            if (!plannerForm) {
                return;
            }
            plannerForm.elements.destination.value = trip.destination || "";
            plannerForm.elements.starting_city.value = trip.starting_city || "";
            plannerForm.elements.travel_date.value =
                trip.travel_date && trip.travel_date >= new Date().toISOString().slice(0, 10)
                    ? trip.travel_date
                    : document.getElementById("tripPlannerForm").elements.travel_date.min;
            plannerForm.elements.days.value = trip.days || 5;
            plannerForm.elements.budget_inr.value = trip.budget_inr || "";
            plannerForm.elements.travellers.value = trip.travellers || 2;
            plannerForm.elements.travel_style.value = trip.travel_style || "comfort";
            plannerForm.querySelectorAll('input[name="interests"]').forEach(input => {
                input.checked = Array.isArray(interests) && interests.includes(input.value);
            });
            const weatherContext = document.getElementById("tripPlannerWeatherContext");
            if (weatherContext) {
                weatherContext.value = "";
            }
            document.getElementById("tripPlannerStatus").textContent =
                trip.travel_date && trip.travel_date < new Date().toISOString().slice(0, 10)
                    ? "This saved itinerary is from the past. Its date was moved to today; review the details before generating again."
                    : "Trip details loaded from My Journey. Review them before generating.";
            document.getElementById("tripmind").scrollIntoView({ behavior: "smooth", block: "start" });
        };

        const renderProfile = profile => {
            profileForm.elements.name.value = profile.name || "";
            profileForm.elements.email.value = profile.email || "";
            profileForm.elements.preferred_travel_style.value =
                profile.preferred_travel_style || "comfort";
            profileForm.elements.preferred_budget_min_inr.value =
                profile.preferred_budget_min_inr || "";
            profileForm.elements.preferred_budget_max_inr.value =
                profile.preferred_budget_max_inr || "";
            profileForm.querySelectorAll('input[name="favorite_categories"]').forEach(input => {
                input.checked = profile.favorite_categories.includes(input.value);
            });
            document.getElementById("journeyAvatar").textContent =
                (profile.name || "T").trim().charAt(0).toUpperCase();
        };

        const renderTrips = trips => {
            tripsGrid.textContent = "";
            historyList.textContent = "";
            const completedTrips = trips.filter(trip => trip.status === "completed");
            const formatTripDates = trip => (
                trip.start_date && trip.end_date
                    ? `${trip.start_date} – ${trip.end_date}`
                    : "Dates not set"
            );
            document.getElementById("journeyHistoryEmpty").hidden = completedTrips.length > 0;
            document.getElementById("journeyTripsEmpty").hidden = trips.length > 0;

            trips.forEach(trip => {
                const card = document.createElement("article");
                const content = document.createElement("div");
                const status = document.createElement("span");
                const title = document.createElement("h4");
                const details = document.createElement("p");
                const cost = document.createElement("p");
                const actions = document.createElement("div");

                card.className = "journey-card";
                content.className = "journey-card-content";
                status.textContent = trip.start_date
                    ? `${trip.status.charAt(0).toUpperCase()}${trip.status.slice(1)}`
                    : "Upcoming · dates not set";
                title.textContent = trip.destination;
                details.textContent =
                    `${formatTripDates(trip)} · ${trip.days} day(s) · ${trip.travellers} traveller(s)` +
                    (trip.starting_city ? ` · from ${trip.starting_city}` : "");
                cost.textContent =
                    `Approx. ${currency.format(trip.estimate.total_estimated_cost_inr)} · ` +
                    `available ${currency.format(trip.budget_inr)}`;
                actions.className = "journey-card-actions";
                actions.appendChild(createJourneyButton("Edit trip", "edit-trip", trip.id));
                actions.appendChild(createJourneyButton("Delete", "delete-trip", trip.id));
                content.append(status, title, details, cost, actions);
                card.appendChild(content);
                tripsGrid.appendChild(card);
            });

            completedTrips.forEach(trip => {
                const entry = document.createElement("article");
                const details = document.createElement("div");
                const title = document.createElement("h4");
                const dates = document.createElement("span");
                const notes = document.createElement("p");
                const actions = document.createElement("div");
                entry.className = "journey-history-entry";
                title.textContent = trip.destination;
                dates.textContent =
                    `${formatTripDates(trip)} · ${trip.days} day(s) · ${trip.travellers} traveller(s)`;
                notes.textContent = trip.travel_notes || "No personal note yet. Add one by editing this trip.";
                actions.className = "journey-card-actions";
                actions.appendChild(createJourneyButton("Edit trip or note", "edit-trip", trip.id));
                details.append(title, dates, notes, actions);
                entry.appendChild(details);
                historyList.appendChild(entry);
            });
        };

        const renderFavorites = favorites => {
            favoritesGrid.textContent = "";
            document.getElementById("journeySavedPlacesEmpty").hidden = favorites.length > 0;
            favorites.forEach(place => {
                const card = document.createElement("article");
                const content = document.createElement("div");
                const category = document.createElement("span");
                const title = document.createElement("h4");
                const location = document.createElement("p");
                const description = document.createElement("p");
                const actions = document.createElement("div");
                card.className = "journey-card";
                content.className = "journey-card-content";
                addJourneyCardImage(card, place.image_url, place.name);
                category.textContent = place.category;
                card.dataset.category = place.category;
                title.textContent = place.name;
                location.textContent = place.location;
                description.textContent = place.description || "Saved from Explore360.";
                actions.className = "journey-card-actions";
                actions.appendChild(createJourneyButton("Plan this destination", "plan-place", place.place_id));
                actions.appendChild(createJourneyButton("Remove", "remove-place", place.place_id));
                content.append(category, title, location, description, actions);
                card.appendChild(content);
                favoritesGrid.appendChild(card);
            });
        };

        const renderItineraries = itineraries => {
            itinerariesGrid.textContent = "";
            document.getElementById("journeyItinerariesEmpty").hidden = itineraries.length > 0;
            itineraries.forEach(itinerary => {
                const card = document.createElement("article");
                const content = document.createElement("div");
                const type = document.createElement("span");
                const title = document.createElement("h4");
                const summary = document.createElement("p");
                const cost = document.createElement("p");
                const actions = document.createElement("div");
                card.className = "journey-card";
                content.className = "journey-card-content";
                type.textContent = `TripMind AI · ${itinerary.travel_style}`;
                title.textContent = itinerary.destination;
                summary.textContent =
                    `${itinerary.travel_date} · ${itinerary.days} day(s) · ${itinerary.travellers} traveller(s)`;
                cost.textContent = `Estimated total · ${currency.format(itinerary.total_estimated_cost_inr)}`;
                actions.className = "journey-card-actions";
                actions.appendChild(createJourneyButton("View itinerary", "view-itinerary", itinerary.id));
                actions.appendChild(createJourneyButton("Reuse plan", "reuse-itinerary", itinerary.id));
                actions.appendChild(createJourneyButton("Delete", "delete-itinerary", itinerary.id));
                content.append(type, title, summary, cost, actions);
                card.appendChild(content);
                itinerariesGrid.appendChild(card);
            });
        };

        const renderItineraryDetail = data => {
            const itinerary = data.itinerary;
            const title = document.getElementById("journeyItineraryTitle");
            const daysGrid = document.getElementById("journeyItineraryDays");
            const tips = document.getElementById("journeyItineraryTips");
            title.textContent =
                `${itinerary.destination} · ${currency.format(itinerary.total_estimated_cost_inr)} estimated`;
            daysGrid.textContent = "";
            tips.textContent = "";
            const appendList = (container, heading, items) => {
                const section = document.createElement("section");
                const label = document.createElement("h5");
                const list = document.createElement("ul");
                label.textContent = heading;
                items.forEach(text => {
                    const item = document.createElement("li");
                    item.textContent = text;
                    list.appendChild(item);
                });
                section.append(label, list);
                container.appendChild(section);
            };
            itinerary.days.forEach(day => {
                const card = document.createElement("article");
                const heading = document.createElement("div");
                const dateLabel = document.createElement("span");
                const dayTitle = document.createElement("h4");
                const expense = document.createElement("p");
                card.className = "tripmind-day-card";
                heading.className = "tripmind-day-card-heading";
                dateLabel.textContent = `DAY ${day.day} · ${day.date}`;
                dayTitle.textContent = day.title;
                expense.className = "tripmind-day-expense";
                expense.textContent = `Estimated expenses · ${currency.format(day.estimated_expenses_inr)}`;
                heading.append(dateLabel, dayTitle);
                card.appendChild(heading);
                appendList(card, "Recommended activities", day.activities);
                appendList(card, "Suggested attractions", day.suggested_attractions);
                appendList(card, "Food recommendations", day.food_recommendations);
                card.appendChild(expense);
                daysGrid.appendChild(card);
            });
            itinerary.travel_tips.forEach(tip => {
                const item = document.createElement("li");
                item.textContent = tip;
                tips.appendChild(item);
            });
            itineraryDetail.hidden = false;
            itineraryDetail.scrollIntoView({ behavior: "smooth", block: "start" });
        };

        const refreshJourneyItineraryList = async () => {
            const data = await journeyRequest("/api/journey/itineraries");
            renderItineraries(data.itineraries);
        };
        refreshJourneyItineraries = refreshJourneyItineraryList;

        const renderJourneyAnalytics = analytics => {
            document.getElementById("journeyTripsPlanned").textContent =
                analytics.trips_planned;
            document.getElementById("journeyTripsCompleted").textContent =
                analytics.completed_trips;
            document.getElementById("journeySavedCount").textContent =
                analytics.saved_destinations;
            document.getElementById("journeyEstimatedSpend").textContent =
                currency.format(analytics.total_estimated_spending_inr);
            document.getElementById("journeyActualSpend").textContent =
                currency.format(analytics.total_actual_spending_inr);
            document.getElementById("journeyUpcomingCount").textContent =
                analytics.upcoming_trips;
        };

        refreshJourneySummary = async () => {
            const [tripsData, analyticsData] = await Promise.all([
                journeyRequest("/api/journey/trips"),
                journeyRequest("/api/journey/analytics")
            ]);
            renderTrips(tripsData.trips);
            renderJourneyAnalytics(analyticsData.analytics);
        };

        const refreshJourney = async () => {
            journeyStatus.classList.remove("is-error");
            journeyStatus.textContent = "Loading your personal travel space…";
            try {
                const [tripsData, favoritesData, itinerariesData, profileData, analyticsData] =
                    await Promise.all([
                        journeyRequest("/api/journey/trips"),
                        journeyRequest("/api/destinations/favorites"),
                        journeyRequest("/api/journey/itineraries"),
                        journeyRequest("/api/journey/profile"),
                        journeyRequest("/api/journey/analytics")
                    ]);
                renderTrips(tripsData.trips);
                renderFavorites(favoritesData.favorites);
                renderItineraries(itinerariesData.itineraries);
                renderProfile(profileData.profile);
                renderJourneyAnalytics(analyticsData.analytics);
                journeyStatus.textContent = "Your trips and profile are private to your account.";
            } catch (error) {
                journeyStatus.textContent = error.message || "My Journey could not be loaded.";
                journeyStatus.classList.add("is-error");
            }
        };

        const editTrip = async tripId => {
            const data = await journeyRequest("/api/journey/trips");
            const trip = data.trips.find(item => String(item.id) === String(tripId));
            if (!trip) {
                throw new Error("That saved trip is no longer available.");
            }
            tripForm.elements.trip_id.value = trip.id;
            tripForm.elements.destination.value = trip.destination;
            tripForm.elements.starting_city.value = trip.starting_city || "";
            tripForm.elements.start_date.value = trip.start_date || "";
            tripForm.elements.days.value = trip.days;
            tripForm.elements.travellers.value = trip.travellers;
            tripForm.elements.budget_inr.value = trip.budget_inr;
            tripForm.elements.travel_style.value = trip.travel_style;
            tripForm.elements.travel_notes.value = trip.travel_notes || "";
            tripSave.textContent = "Update this trip ↗";
            tripCancel.hidden = false;
            tripStatus.textContent = `Editing your ${trip.destination} trip.`;
            tripForm.scrollIntoView({ behavior: "smooth", block: "center" });
            tripForm.elements.destination.focus({ preventScroll: true });
        };

        tripForm.addEventListener("submit", async event => {
            event.preventDefault();
            const tripId = tripForm.elements.trip_id.value;
            const payload = Object.fromEntries(new FormData(tripForm).entries());
            delete payload.trip_id;
            tripSave.disabled = true;
            tripStatus.classList.remove("is-error");
            tripStatus.textContent = tripId ? "Updating your trip…" : "Saving your trip…";
            try {
                await journeyRequest(
                    tripId ? `/api/journey/trips/${encodeURIComponent(tripId)}` : "/api/journey/trips",
                    {
                        method: tripId ? "PUT" : "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload)
                    }
                );
                tripForm.reset();
                tripForm.elements.days.value = 5;
                tripForm.elements.travellers.value = 2;
                tripForm.elements.travel_style.value = "comfort";
                tripForm.elements.trip_id.value = "";
                tripSave.textContent = "Save this trip ↗";
                tripCancel.hidden = true;
                tripStatus.textContent = tripId ? "Trip updated." : "Trip saved to My Journey.";
                await refreshJourney();
            } catch (error) {
                tripStatus.textContent = error.message || "Could not save this trip.";
                tripStatus.classList.add("is-error");
            } finally {
                tripSave.disabled = false;
            }
        });

        tripCancel.addEventListener("click", () => {
            tripForm.reset();
            tripForm.elements.trip_id.value = "";
            tripForm.elements.days.value = 5;
            tripForm.elements.travellers.value = 2;
            tripForm.elements.travel_style.value = "comfort";
            tripSave.textContent = "Save this trip ↗";
            tripCancel.hidden = true;
            tripStatus.textContent = "Trip editing cancelled.";
        });

        const handleTripAction = async event => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const tripId = button.dataset.id;
            if (button.dataset.action === "edit-trip") {
                try {
                    await editTrip(tripId);
                } catch (error) {
                    journeyStatus.textContent = error.message;
                    journeyStatus.classList.add("is-error");
                }
                return;
            }
            if (button.dataset.action === "delete-trip") {
                if (!window.confirm("Delete this trip and its linked expense records?")) {
                    return;
                }
                button.disabled = true;
                try {
                    await journeyRequest(`/api/journey/trips/${encodeURIComponent(tripId)}`, {
                        method: "DELETE"
                    });
                    tripStatus.textContent = "Trip deleted.";
                    await refreshJourney();
                } catch (error) {
                    tripStatus.textContent = error.message || "Could not delete this trip.";
                    tripStatus.classList.add("is-error");
                    button.disabled = false;
                }
            }
        };
        tripsGrid.addEventListener("click", handleTripAction);
        historyList.addEventListener("click", handleTripAction);

        favoritesGrid.addEventListener("click", async event => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const placeId = button.dataset.id;
            button.disabled = true;
            try {
                if (button.dataset.action === "remove-place") {
                    await journeyRequest(`/api/destinations/favorites/${encodeURIComponent(placeId)}`, {
                        method: "DELETE"
                    });
                    await refreshJourney();
                } else if (button.dataset.action === "plan-place") {
                    const card = button.closest(".journey-card");
                    const categoryInterests = {
                        mountains: ["nature"],
                        beaches: ["relaxation"],
                        temples: ["culture"],
                        adventure: ["adventure"],
                        wildlife: ["nature"],
                        historical: ["history"],
                        search: ["culture"]
                    };
                    useTripMind(
                        { destination: card.querySelector("h4").textContent },
                        categoryInterests[card.dataset.category] || ["culture"]
                    );
                }
            } catch (error) {
                journeyStatus.textContent = error.message || "Could not update this saved destination.";
                journeyStatus.classList.add("is-error");
                button.disabled = false;
            }
        });

        itinerariesGrid.addEventListener("click", async event => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const itineraryId = button.dataset.id;
            button.disabled = true;
            try {
                if (button.dataset.action === "delete-itinerary") {
                    await journeyRequest(`/api/journey/itineraries/${encodeURIComponent(itineraryId)}`, {
                        method: "DELETE"
                    });
                    itineraryDetail.hidden = true;
                    await refreshJourneyItineraryList();
                } else {
                    const data = await journeyRequest(
                        `/api/journey/itineraries/${encodeURIComponent(itineraryId)}`
                    );
                    if (button.dataset.action === "view-itinerary") {
                        renderItineraryDetail(data);
                    } else {
                        useTripMind(data.trip, data.trip.interests);
                    }
                }
            } catch (error) {
                journeyStatus.textContent = error.message || "Could not open this itinerary.";
                journeyStatus.classList.add("is-error");
            } finally {
                button.disabled = false;
            }
        });

        document.getElementById("journeyItineraryClose").addEventListener("click", () => {
            itineraryDetail.hidden = true;
        });

        document.addEventListener("tripverse:favorites-updated", async () => {
            try {
                const [favoritesData, analyticsData] = await Promise.all([
                    journeyRequest("/api/destinations/favorites"),
                    journeyRequest("/api/journey/analytics")
                ]);
                renderFavorites(favoritesData.favorites);
                renderJourneyAnalytics(analyticsData.analytics);
            } catch (error) {
                journeyStatus.textContent = error.message || "Saved destinations could not refresh.";
                journeyStatus.classList.add("is-error");
            }
        });

        profileForm.addEventListener("submit", async event => {
            event.preventDefault();
            const payload = Object.fromEntries(new FormData(profileForm).entries());
            payload.favorite_categories = Array.from(
                profileForm.querySelectorAll('input[name="favorite_categories"]:checked')
            ).map(input => input.value);
            profileSave.disabled = true;
            profileStatus.classList.remove("is-error");
            profileStatus.textContent = "Updating your profile…";
            try {
                const data = await journeyRequest("/api/journey/profile", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });
                renderProfile(data.profile);
                profileStatus.textContent = "Your profile preferences have been saved.";
                const dashboardName = document.querySelector(".dashboard-user");
                if (dashboardName) {
                    dashboardName.textContent = data.profile.name;
                }
                const navAvatar = document.querySelector(".dashboard-nav .user-avatar");
                if (navAvatar) {
                    navAvatar.textContent = data.profile.name.trim().charAt(0).toUpperCase();
                }
                const accountDetails = document.querySelectorAll(".dashboard-profile .profile-details strong");
                if (accountDetails.length >= 2) {
                    accountDetails[0].textContent = data.profile.name;
                    accountDetails[1].textContent = data.profile.email;
                }
            } catch (error) {
                profileStatus.textContent = error.message || "Could not update your profile.";
                profileStatus.classList.add("is-error");
            } finally {
                profileSave.disabled = false;
            }
        });

        refreshJourney();
    }

});