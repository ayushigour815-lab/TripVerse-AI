import os
from google.genai.errors import APIError as GeminiAPIError
from openai import (
    APIConnectionError,
    APIError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    OpenAI,
    RateLimitError,
)


class AIProviderError(Exception):
    status_code = 502
    category = "api"


class AIConfigurationError(AIProviderError):
    status_code = 503
    category = "configuration"


class AIAuthenticationError(AIProviderError):
    status_code = 503
    category = "authentication"


class AIRateLimitError(AIProviderError):
    status_code = 429
    category = "rate_limit"


class AITimeoutError(AIProviderError):
    status_code = 504
    category = "timeout"


class AIConnectionError(AIProviderError):
    status_code = 502
    category = "connection"


class AIResponseError(AIProviderError):
    category = "response"


def _selected_provider():
    provider = os.environ.get("AI_PROVIDER", "local").strip().lower()
    if provider not in {"openai", "gemini"}:
        raise AIConfigurationError("AI_PROVIDER must be either 'openai' or 'gemini'.")
    return provider


def _api_key_for(provider):
    key_name = "OPENAI_API_KEY" if provider == "openai" else "GEMINI_API_KEY"
    api_key = os.environ.get(key_name, "").strip()
    if not api_key:
        raise AIConfigurationError(f"{key_name} is not configured.")
    return api_key


def generate_ai_text(system_instruction, prompt, *, max_output_tokens, timeout):
    provider = _selected_provider()
    api_key = _api_key_for(provider)

    try:
        if provider == "openai":
            client = OpenAI(api_key=api_key, timeout=timeout, max_retries=1)
            completion = client.chat.completions.create(
                model=os.environ.get("OPENAI_MODEL") or "gpt-4o-mini",
                messages=[
                    {"role": "system", "content": system_instruction},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                max_completion_tokens=max_output_tokens,
            )
            content = completion.choices[0].message.content
        else:
            from google import genai
            from google.genai import types

            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=timeout * 1000),
            )
            response = client.models.generate_content(
                model=os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    max_output_tokens=max_output_tokens,
                ),
            )
            content = response.text
    except AuthenticationError as error:
        raise AIAuthenticationError() from error
    except RateLimitError as error:
        raise AIRateLimitError() from error
    except APITimeoutError as error:
        raise AITimeoutError() from error
    except APIConnectionError as error:
        raise AIConnectionError() from error
    except APIStatusError as error:
        if error.status_code in {401, 403}:
            raise AIAuthenticationError() from error
        if error.status_code == 429:
            raise AIRateLimitError() from error
        raise AIProviderError() from error
    except APIError as error:
        raise AIProviderError() from error
    except GeminiAPIError as error:
        status_code = getattr(error, "code", None)
        if status_code in {408, 504}:
            raise AITimeoutError() from error
        if status_code in {401, 403}:
            raise AIAuthenticationError() from error
        if status_code == 429:
            raise AIRateLimitError() from error
        raise AIProviderError() from error
    except Exception as error:
        exception_name = type(error).__name__.casefold()
        if "timeout" in exception_name:
            raise AITimeoutError() from error
        if "connection" in exception_name or "connect" in exception_name:
            raise AIConnectionError() from error
        raise AIProviderError() from error

    if not isinstance(content, str) or not content.strip():
        raise AIResponseError("The selected AI provider returned an empty response.")
    return content
