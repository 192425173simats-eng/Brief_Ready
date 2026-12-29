import base64
import io
import json
import os
import time
import unittest
from types import SimpleNamespace

# Safe fallback env vars so tests run offline even without backend/.env
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key")
os.environ.setdefault("DATA_ENCRYPTION_ACTIVE_KEY_VERSION", "v1")
os.environ.setdefault(
    "DATA_ENCRYPTION_MASTER_KEYS",
    json.dumps({"v1": base64.b64encode(b"0" * 32).decode("ascii")}),
)

from fastapi import HTTPException, UploadFile
from app.schemas import BriefAnalysis, Requirement
from app.services.encryption_service import (
    decrypt_json,
    decrypt_text,
    encrypt_json,
    encrypt_text,
    from_postgres_bytea,
    to_postgres_bytea,
)
from app.services.file_extract_service import MAX_ANALYSIS_CHARS, extract_text_from_uploaded_file
from app.services.nvidia_service import _enforce_mandatory_checks, _instant_local_analyze
from app.services.rate_limit import check_rate_limit, reset_rate_limits
from app.services.verify_evidence import verify_analysis, verify_evidence


def _fake_request(ip: str = "203.0.113.10", forwarded_for: str | None = None):
    headers = {}
    if forwarded_for is not None:
        headers["x-forwarded-for"] = forwarded_for
    return SimpleNamespace(headers=headers, client=SimpleNamespace(host=ip))


class TestEvidenceVerification(unittest.TestCase):
    def test_exact_quote_passes(self):
        req = "We need a 5-page clinic website with online booking and WhatsApp reminders."
        self.assertEqual(verify_evidence(req, "online booking"), "online booking")

    def test_fabricated_quote_rejected(self):
        req = "We need a 5-page clinic website with online booking."
        self.assertIsNone(verify_evidence(req, "HIPAA enterprise SSO integration"))

    def test_negation_mismatch_downgrades_confirmed_requirement(self):
        req = "Build a booking website for our salon. We do NOT want a mobile app right now."
        analysis = BriefAnalysis(
            title="Salon Booking Website",
            problemStatement="Need online booking.",
            expectedOutput="Web booking platform.",
            requirements=[
                Requirement(
                    id="r1",
                    label="Booking Website",
                    status="Confirmed",
                    detail="Salon online booking site.",
                    evidence="Build a booking website for our salon",
                ),
                Requirement(
                    id="r2",
                    label="Mobile App",
                    status="Confirmed",
                    detail="Build an iOS and Android mobile app.",
                    evidence="mobile app",
                ),
            ],
            checklist=["Build booking site"],
            questions=[],
        )

        verified = verify_analysis(req, analysis)
        by_id = {r.id: r for r in verified.requirements}
        self.assertEqual(by_id["r1"].status, "Confirmed")
        self.assertEqual(by_id["r2"].status, "Unclear")
        self.assertIn("negation/exclusion", by_id["r2"].detail)
        self.assertTrue(any("Mobile App" in q for q in verified.questions))


class TestEncryptionService(unittest.TestCase):
    def test_text_and_json_roundtrip(self):
        key = os.urandom(32)
        aad = "brief-ready:test:v1"

        encrypted = encrypt_text("Confidential client brief", key, aad)
        self.assertEqual(decrypt_text(encrypted, key, aad), "Confidential client brief")

        payload = {"title": "Clinic Booking", "clarity": 88}
        enc_json = encrypt_json(payload, key, aad)
        self.assertEqual(decrypt_json(enc_json, key, aad), payload)

    def test_wrong_key_or_tampered_aad_fails(self):
        key_a = os.urandom(32)
        key_b = os.urandom(32)
        encrypted = encrypt_text("Secret scope", key_a, "aad-1")

        with self.assertRaises(Exception):
            decrypt_text(encrypted, key_b, "aad-1")
        with self.assertRaises(Exception):
            decrypt_text(encrypted, key_a, "aad-tampered")

    def test_postgres_bytea_roundtrip(self):
        raw = b"\x00\x01\xfe\xff"
        encoded = to_postgres_bytea(raw)
        self.assertTrue(encoded.startswith("\\x"))
        self.assertEqual(from_postgres_bytea(encoded), raw)


class TestFileExtractionGuards(unittest.IsolatedAsyncioTestCase):
    async def test_rejects_unsupported_extension(self):
        upload = UploadFile(filename="malware.exe", file=io.BytesIO(b"hello world"))
        with self.assertRaises(HTTPException) as ctx:
            await extract_text_from_uploaded_file(upload)
        self.assertEqual(ctx.exception.status_code, 400)

    async def test_rejects_empty_file(self):
        upload = UploadFile(filename="empty.txt", file=io.BytesIO(b""))
        with self.assertRaises(HTTPException) as ctx:
            await extract_text_from_uploaded_file(upload)
        self.assertEqual(ctx.exception.status_code, 400)

    async def test_rejects_corrupted_pdf_cleanly_with_400(self):
        upload = UploadFile(filename="broken.pdf", file=io.BytesIO(b"not a real pdf binary"))
        with self.assertRaises(HTTPException) as ctx:
            await extract_text_from_uploaded_file(upload)
        self.assertEqual(ctx.exception.status_code, 400)

    async def test_truncates_oversized_text_cleanly(self):
        long_text = ("Client wants a booking dashboard with calendar sync. " * 400).encode("utf-8")
        upload = UploadFile(filename="huge.txt", file=io.BytesIO(long_text))
        result = await extract_text_from_uploaded_file(upload)
        self.assertIn("[Truncated to first", result)
        self.assertLessEqual(len(result), MAX_ANALYSIS_CHARS + 120)


class TestRateLimiter(unittest.TestCase):
    def setUp(self):
        reset_rate_limits()

    def test_blocks_after_limit_and_respects_forwarded_ip(self):
        req = _fake_request(ip="10.0.0.1", forwarded_for="198.51.100.42, 10.0.0.1")
        check_rate_limit(req, bucket="test", max_requests=2, window_seconds=60)
        check_rate_limit(req, bucket="test", max_requests=2, window_seconds=60)

        with self.assertRaises(HTTPException) as ctx:
            check_rate_limit(req, bucket="test", max_requests=2, window_seconds=60)
        self.assertEqual(ctx.exception.status_code, 429)

        # Different IP behind same proxy is still allowed
        other_req = _fake_request(ip="10.0.0.1", forwarded_for="198.51.100.99")
        check_rate_limit(other_req, bucket="test", max_requests=2, window_seconds=60)


class TestMandatoryScopeChecks(unittest.TestCase):
    def test_enforces_missing_budget_and_submission_date(self):
        req = "We need a wedding photography portfolio website with a gallery and contact form."
        base = BriefAnalysis(
            title="Wedding Portfolio",
            problemStatement="Portfolio site.",
            expectedOutput="Portfolio website.",
            requirements=[],
            checklist=[],
            questions=[],
        )
        out = _enforce_mandatory_checks(req, base)
        by_label = {r.label: r.status for r in out.requirements}
        self.assertEqual(by_label.get("Budget & Pricing"), "Missing")
        self.assertEqual(by_label.get("Submission Date & Launch Timeline"), "Missing")
        self.assertGreaterEqual(len(out.questions), 2)

    def test_detects_concrete_budget_and_submission_date(self):
        req = "Build a clinic booking app. Budget is ₹45,000 and final submission date is March 15, 2027."
        base = BriefAnalysis(
            title="Clinic Booking App",
            problemStatement="Booking app.",
            expectedOutput="Booking web app.",
            requirements=[],
            checklist=[],
            questions=[],
        )
        out = _enforce_mandatory_checks(req, base)
        by_label = {r.label: (r.status, r.evidence) for r in out.requirements}
        self.assertEqual(by_label["Budget & Pricing"][0], "Confirmed")
        self.assertIn("45,000", by_label["Budget & Pricing"][1] or "")
        self.assertEqual(by_label["Submission Date & Launch Timeline"][0], "Confirmed")
        self.assertIn("March 15, 2027", by_label["Submission Date & Launch Timeline"][1] or "")

    def test_instant_fallback_runs_under_50ms_with_verbatim_quotes(self):
        req = "We need a booking website for fitness coaches. It should feel modern and fast. Launch next month."
        t0 = time.perf_counter()
        out = _instant_local_analyze(req)
        elapsed_ms = (time.perf_counter() - t0) * 1000
        self.assertLess(elapsed_ms, 50.0)
        self.assertTrue(any("budget" in r.label.lower() for r in out.requirements))
        self.assertTrue(any("submission" in r.label.lower() or "timeline" in r.label.lower() for r in out.requirements))


if __name__ == "__main__":
    unittest.main()