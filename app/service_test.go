package app

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLogin(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "test.db"), "users", "polys")
	defer store.Cleanup()

	user := &User{Name: "äijä"}
	if err := user.SetToken("salasana-ö"); err != nil {
		t.Fatalf("SetToken: %v", err)
	}
	user, err := store.Users().New(user)
	if err != nil {
		t.Fatalf("Users().New: %v", err)
	}

	mux := NewRouter(NewService(store)).Mux()

	doLogin := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/login", bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	t.Run("valid credentials issue HttpOnly session cookie without reflecting token", func(t *testing.T) {
		rec := doLogin(`{"username":"äijä","password":"salasana-ö"}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store on /login, got %q", rec.Header().Get("Cache-Control"))
		}

		rawBody := rec.Body.String()
		if strings.Contains(rawBody, `"token"`) || strings.Contains(rawBody, "salasana") {
			t.Fatalf("login response must not leak bearer token or password: %s", rawBody)
		}

		var resp LoginResponse
		if err := json.Unmarshal([]byte(rawBody), &resp); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if resp.User == nil || resp.User.UserID != user.UserID {
			t.Fatalf("expected user %q in login response, got %+v", user.UserID, resp.User)
		}

		// Cookie issued by /login authenticates requests.
		var sessionCookie *http.Cookie
		for _, c := range rec.Result().Cookies() {
			if c.Name == sessionCookieName {
				sessionCookie = c
			}
		}
		if sessionCookie == nil || !sessionCookie.HttpOnly {
			t.Fatalf("expected HttpOnly %s cookie, got %+v", sessionCookieName, sessionCookie)
		}

		cookieReq := httptest.NewRequest(http.MethodGet, "/users", nil)
		cookieReq.AddCookie(sessionCookie)
		cookieRec := httptest.NewRecorder()
		mux.ServeHTTP(cookieRec, cookieReq)
		if cookieRec.Code != http.StatusOK {
			t.Fatalf("expected /users 200 with session cookie, got %d: %s", cookieRec.Code, cookieRec.Body.String())
		}
		if cookieRec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store on /users, got %q", cookieRec.Header().Get("Cache-Control"))
		}

		// CLI/API Bearer tokens still authenticate requests.
		bearerReq := httptest.NewRequest(http.MethodGet, "/users", nil)
		bearerReq.Header.Set("Authorization", NewBearer(user.UserID, "salasana-ö"))
		bearerRec := httptest.NewRecorder()
		mux.ServeHTTP(bearerRec, bearerReq)
		if bearerRec.Code != http.StatusOK {
			t.Fatalf("expected /users 200 with bearer token, got %d: %s", bearerRec.Code, bearerRec.Body.String())
		}
	})

	t.Run("rejects non-JSON content type", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(`{"username":"äijä","password":"salasana-ö"}`))
		req.Header.Set("Content-Type", "text/plain")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnsupportedMediaType {
			t.Fatalf("expected 415 for text/plain login, got %d: %s", rec.Code, rec.Body.String())
		}
	})

	for _, tc := range []struct {
		name string
		body string
		code int
	}{
		{"wrong password", `{"username":"äijä","password":"wrong"}`, http.StatusUnauthorized},
		{"unknown user", `{"username":"nobody","password":"salasana-ö"}`, http.StatusUnauthorized},
		{"empty credentials", `{"username":"","password":""}`, http.StatusUnauthorized},
		{"invalid json", `{`, http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := doLogin(tc.body)
			if rec.Code != tc.code {
				t.Fatalf("expected %d, got %d: %s", tc.code, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestAuthErrorIsGeneric(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "enum.db"), "users", "polys")
	defer store.Cleanup()

	svc := NewService(store)
	if _, err := svc.upsertDiscordUser("424242", "Viking"); err != nil {
		t.Fatalf("upsertDiscordUser: %v", err)
	}
	mux := NewRouter(svc).Mux()

	probe := func(authHeader string) (int, string) {
		req := httptest.NewRequest(http.MethodGet, "/users", nil)
		if authHeader != "" {
			req.Header.Set("Authorization", authHeader)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec.Code, rec.Body.String()
	}

	c1, b1 := probe(NewBearer("discord:424242", "wrong"))
	c2, b2 := probe(NewBearer("discord:999999", "wrong"))
	c3, b3 := probe("Bearer not-base64")
	c4, b4 := probe("")

	for _, tc := range []struct {
		name string
		code int
		body string
	}{
		{"existing discord user", c1, b1},
		{"missing discord user", c2, b2},
		{"malformed bearer", c3, b3},
		{"missing auth", c4, b4},
	} {
		if tc.code != http.StatusUnauthorized {
			t.Fatalf("%s: expected 401, got %d", tc.name, tc.code)
		}
		if tc.body != "unauthorized\n" {
			t.Fatalf("%s: expected generic unauthorized body, got %q", tc.name, tc.body)
		}
	}
}

func TestSessionCookieValidationPersistenceAndRevocation(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "persist.db")

	store1 := NewStore(dbPath, "users", "polys")
	user, err := store1.Users().New(&User{Name: "odin", Rights: []AccessRight{Create, Read}})
	if err != nil {
		t.Fatalf("Users().New: %v", err)
	}
	svc1 := NewService(store1)
	validCookieVal, _, err := svc1.createSession(user.UserID, time.Now().Add(time.Hour))
	if err != nil {
		t.Fatalf("createSession: %v", err)
	}
	expiredCookieVal, _, err := svc1.createSession(user.UserID, time.Now().Add(-time.Minute))
	if err != nil {
		t.Fatalf("createSession expired: %v", err)
	}
	secondCookieVal, _, err := svc1.createSession(user.UserID, time.Now().Add(time.Hour))
	if err != nil {
		t.Fatalf("createSession second: %v", err)
	}
	store1.Cleanup()

	// Re-open DB without an explicit session secret; persisted secret and sessions should still verify.
	store2 := NewStore(dbPath, "users", "polys")
	defer store2.Cleanup()
	svc2 := NewService(store2)
	mux := NewRouter(svc2).Mux()

	for _, tc := range []struct {
		name   string
		cookie string
		want   int
	}{
		{"valid persisted cookie", validCookieVal, http.StatusOK},
		{"expired cookie", expiredCookieVal, http.StatusUnauthorized},
		{"tampered cookie", validCookieVal + "x", http.StatusUnauthorized},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/users", nil)
			req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: tc.cookie})
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("expected %d, got %d: %s", tc.want, rec.Code, rec.Body.String())
			}
		})
	}

	// Logout clears the cookie AND revokes the session server-side so a copied cookie stops working.
	req := httptest.NewRequest(http.MethodPost, "/logout", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: validCookieVal})
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 from /logout, got %d", rec.Code)
	}
	var cleared bool
	for _, c := range rec.Result().Cookies() {
		if c.Name == sessionCookieName && c.MaxAge < 0 {
			cleared = true
		}
	}
	if !cleared {
		t.Fatalf("expected %s cookie to be cleared on /logout", sessionCookieName)
	}

	replayReq := httptest.NewRequest(http.MethodGet, "/users", nil)
	replayReq.AddCookie(&http.Cookie{Name: sessionCookieName, Value: validCookieVal})
	replayRec := httptest.NewRecorder()
	mux.ServeHTTP(replayRec, replayReq)
	if replayRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected copied cookie to be rejected after /logout, got %d", replayRec.Code)
	}

	// Second session still works until revoked via DeleteUserSessions.
	secondReq := httptest.NewRequest(http.MethodGet, "/users", nil)
	secondReq.AddCookie(&http.Cookie{Name: sessionCookieName, Value: secondCookieVal})
	secondRec := httptest.NewRecorder()
	mux.ServeHTTP(secondRec, secondReq)
	if secondRec.Code != http.StatusOK {
		t.Fatalf("expected second session to remain valid, got %d", secondRec.Code)
	}

	n, err := store2.DeleteUserSessions(user.UserID)
	if err != nil || n != 1 {
		t.Fatalf("DeleteUserSessions: count=%d err=%v", n, err)
	}
	revokedReq := httptest.NewRequest(http.MethodGet, "/users", nil)
	revokedReq.AddCookie(&http.Cookie{Name: sessionCookieName, Value: secondCookieVal})
	revokedRec := httptest.NewRecorder()
	mux.ServeHTTP(revokedRec, revokedReq)
	if revokedRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected revoked user session to fail, got %d", revokedRec.Code)
	}
}

func TestRequireAuthAndSSE(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "auth.db"), "users", "polys")
	defer store.Cleanup()

	user := &User{Name: "thor", Rights: []AccessRight{Create, Read}}
	if err := user.SetToken("mjolnir"); err != nil {
		t.Fatalf("SetToken: %v", err)
	}
	user, err := store.Users().New(user)
	if err != nil {
		t.Fatalf("Users().New: %v", err)
	}

	t.Run("default public read preserves upstream behavior", func(t *testing.T) {
		svc, err := NewServiceWithConfig(store, AuthConfig{RequireAuth: false})
		if err != nil {
			t.Fatalf("NewServiceWithConfig: %v", err)
		}
		mux := NewRouter(svc).Mux()

		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/polys", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("expected public /polys 200, got %d", rec.Code)
		}
	})

	t.Run("require-auth gates /polys and /events and terminates SSE on logout", func(t *testing.T) {
		svc, err := NewServiceWithConfig(store, AuthConfig{RequireAuth: true})
		if err != nil {
			t.Fatalf("NewServiceWithConfig: %v", err)
		}
		srv := httptest.NewServer(NewRouter(svc).Mux())
		defer srv.Close()

		// Unauthenticated requests to /polys and /events must fail with 401.
		for _, path := range []string{"/polys", "/events?stream=points"} {
			resp, err := http.Get(srv.URL + path)
			if err != nil {
				t.Fatalf("GET %s: %v", path, err)
			}
			resp.Body.Close()
			if resp.StatusCode != http.StatusUnauthorized {
				t.Fatalf("expected 401 for unauthenticated %s, got %d", path, resp.StatusCode)
			}
		}

		// Session endpoint reports requireAuth=true, user=null, and no-store.
		resp, err := http.Get(srv.URL + "/session")
		if err != nil {
			t.Fatalf("GET /session: %v", err)
		}
		if resp.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store on /session, got %q", resp.Header.Get("Cache-Control"))
		}
		var sess SessionResponse
		if err := json.NewDecoder(resp.Body).Decode(&sess); err != nil {
			t.Fatalf("decode /session: %v", err)
		}
		resp.Body.Close()
		if sess.User != nil || !sess.RequireAuth || sess.Discord {
			t.Fatalf("unexpected /session response: %+v", sess)
		}

		// Authenticated SSE stream works with session cookie, delivers broadcasted ping, and closes on logout.
		cookieVal, _, err := svc.createSession(user.UserID, time.Now().Add(time.Hour))
		if err != nil {
			t.Fatalf("createSession: %v", err)
		}

		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		sseReq, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/events?stream=points", nil)
		if err != nil {
			t.Fatalf("NewRequest: %v", err)
		}
		sseReq.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookieVal})

		sseResp, err := http.DefaultClient.Do(sseReq)
		if err != nil {
			t.Fatalf("GET /events: %v", err)
		}
		defer sseResp.Body.Close()
		if sseResp.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 for authenticated /events, got %d", sseResp.StatusCode)
		}
		if sseResp.Header.Get("Cache-Control") != "no-cache" {
			t.Fatalf("expected Cache-Control: no-cache on /events, got %q", sseResp.Header.Get("Cache-Control"))
		}

		// Trigger a ping via Bearer token to confirm Bearer auth + SSE delivery work together.
		pingErrCh := make(chan error, 1)
		go func() {
			time.Sleep(50 * time.Millisecond)
			pingReq, _ := http.NewRequest(http.MethodPut, srv.URL+"/ping", strings.NewReader(`[{"x":"10","y":"20"}]`))
			pingReq.Header.Set("Authorization", NewBearer(user.UserID, "mjolnir"))
			r, err := http.DefaultClient.Do(pingReq)
			if err != nil {
				pingErrCh <- err
				return
			}
			r.Body.Close()
			if r.StatusCode != http.StatusOK {
				pingErrCh <- errors.New(r.Status)
				return
			}
			pingErrCh <- nil
		}()

		scanner := bufio.NewScanner(sseResp.Body)
		gotPing := false
		for scanner.Scan() {
			if strings.Contains(scanner.Text(), "event: ping") {
				gotPing = true
				break
			}
		}
		if err := <-pingErrCh; err != nil {
			t.Fatalf("PUT /ping failed: %v", err)
		}
		if !gotPing {
			t.Fatalf("did not receive SSE ping event (err=%v)", scanner.Err())
		}

		// Logout with that session cookie must terminate the live SSE stream promptly.
		logoutReq, _ := http.NewRequest(http.MethodPost, srv.URL+"/logout", nil)
		logoutReq.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookieVal})
		logoutResp, err := http.DefaultClient.Do(logoutReq)
		if err != nil {
			t.Fatalf("POST /logout: %v", err)
		}
		logoutResp.Body.Close()

		done := make(chan struct{})
		go func() {
			_, _ = io.Copy(io.Discard, sseResp.Body)
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(1 * time.Second):
			t.Fatal("expected SSE stream to close after session logout")
		}
	})
}

func TestCSRFProtection(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "csrf.db"), "users", "polys")
	defer store.Cleanup()

	user := &User{Name: "freya", Rights: []AccessRight{Create, Read}}
	if err := user.SetToken("secret"); err != nil {
		t.Fatalf("SetToken: %v", err)
	}
	user, err := store.Users().New(user)
	if err != nil {
		t.Fatalf("Users().New: %v", err)
	}

	svc, err := NewServiceWithConfig(store, AuthConfig{
		PublicURL: "https://kort.example.com",
	})
	if err != nil {
		t.Fatalf("NewServiceWithConfig: %v", err)
	}
	mux := NewRouter(svc).Mux()

	cookieVal, _, err := svc.createSession(user.UserID, time.Now().Add(time.Hour))
	if err != nil {
		t.Fatalf("createSession: %v", err)
	}

	polyBody := `{"kind":"marker","points":[{"x":"1","y":"2"}]}`

	for _, tc := range []struct {
		name        string
		origin      string
		secFetch    string
		contentType string
		bearer      bool
		want        int
	}{
		{
			name:        "blocks sibling subdomain origin",
			origin:      "https://evil.example.com",
			secFetch:    "same-site",
			contentType: "application/json",
			want:        http.StatusForbidden,
		},
		{
			name:        "blocks same-site Sec-Fetch-Site without Origin",
			secFetch:    "same-site",
			contentType: "application/json",
			want:        http.StatusForbidden,
		},
		{
			name:        "blocks text/plain form POST on cookie auth",
			origin:      "https://kort.example.com",
			secFetch:    "same-origin",
			contentType: "text/plain",
			want:        http.StatusUnsupportedMediaType,
		},
		{
			name:        "allows same-origin JSON cookie POST",
			origin:      "https://kort.example.com",
			secFetch:    "same-origin",
			contentType: "application/json",
			want:        http.StatusOK,
		},
		{
			name:   "allows Bearer API POST without Content-Type",
			bearer: true,
			want:   http.StatusOK,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/poly", strings.NewReader(polyBody))
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if tc.secFetch != "" {
				req.Header.Set("Sec-Fetch-Site", tc.secFetch)
			}
			if tc.contentType != "" {
				req.Header.Set("Content-Type", tc.contentType)
			}
			if tc.bearer {
				req.Header.Set("Authorization", NewBearer(user.UserID, "secret"))
			} else {
				req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookieVal})
			}

			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("expected %d, got %d: %s", tc.want, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestAuthRateLimit(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "ratelimit.db"), "users", "polys")
	defer store.Cleanup()

	svc := NewService(store)
	svc.authLimiter = newRateLimiter(2, time.Minute)
	mux := NewRouter(svc).Mux()

	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(`{"username":"a","password":"b"}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "198.51.100.10:12345"
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if i < 2 && rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: expected 401, got %d", i+1, rec.Code)
		}
		if i == 2 {
			if rec.Code != http.StatusTooManyRequests {
				t.Fatalf("attempt 3: expected 429, got %d", rec.Code)
			}
			if rec.Header().Get("Retry-After") == "" {
				t.Fatal("expected Retry-After header on 429")
			}
		}
	}
}

func TestObjectDelete(t *testing.T) {
	store := NewStore(filepath.Join(t.TempDir(), "del.db"), "users", "polys")
	defer store.Cleanup()

	p, err := store.Polys().New(NewPoly(NewPolyData{Kind: "marker"}, "u1"))
	if err != nil {
		t.Fatalf("Polys().New: %v", err)
	}
	if err := store.Polys().Delete(p.PolyID); err != nil {
		t.Fatalf("Polys().Delete: %v", err)
	}
	if _, err := store.Polys().Get(p.PolyID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound after delete, got %v", err)
	}
}

func TestAuthConfigValidation(t *testing.T) {
	if err := (AuthConfig{}).Validate(); err != nil {
		t.Fatalf("empty config should be valid: %v", err)
	}

	if err := (AuthConfig{SessionSecret: "too-short"}).Validate(); err == nil {
		t.Fatal("expected error for short SessionSecret")
	}

	if err := (AuthConfig{SessionSecret: strings.Repeat("a", 32)}).Validate(); err != nil {
		t.Fatalf("32-byte SessionSecret should be valid: %v", err)
	}

	if err := (AuthConfig{PublicURL: "not-a-url"}).Validate(); err == nil {
		t.Fatal("expected error for invalid PublicURL even without Discord")
	}

	if err := (AuthConfig{DiscordClientID: "cid"}).Validate(); err == nil {
		t.Fatal("expected error for partial Discord config")
	}

	if err := (AuthConfig{
		DiscordClientID:     "cid",
		DiscordClientSecret: "csec",
		DiscordGuildID:      "gid",
		PublicURL:           "not-a-url",
	}).Validate(); err == nil {
		t.Fatal("expected error for invalid PublicURL")
	}

	if err := (AuthConfig{
		DiscordClientID:     "cid",
		DiscordClientSecret: "csec",
		DiscordGuildID:      "gid",
		PublicURL:           "https://kort.example.com",
	}).Validate(); err != nil {
		t.Fatalf("complete config should be valid: %v", err)
	}
}

func TestDiscordOAuth(t *testing.T) {
	var memberStatus int
	var memberBody string
	var expectedChallenge string

	discordMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/oauth2/token":
			if err := r.ParseForm(); err != nil {
				http.Error(w, "bad form", http.StatusBadRequest)
				return
			}
			if r.FormValue("client_id") != "cid" || r.FormValue("client_secret") != "csec" || r.FormValue("code") != "good-code" {
				http.Error(w, "invalid grant", http.StatusBadRequest)
				return
			}
			verifier := r.FormValue("code_verifier")
			sum := sha256.Sum256([]byte(verifier))
			gotChallenge := base64.RawURLEncoding.EncodeToString(sum[:])
			if verifier == "" || gotChallenge != expectedChallenge {
				http.Error(w, "invalid pkce verifier", http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"access_token":"discord-access-tok"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/v10/users/@me/guilds/999/member":
			if r.Header.Get("Authorization") != "Bearer discord-access-tok" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(memberStatus)
			_, _ = w.Write([]byte(memberBody))
		default:
			http.NotFound(w, r)
		}
	}))
	defer discordMock.Close()

	store := NewStore(filepath.Join(t.TempDir(), "discord.db"), "users", "polys")
	defer store.Cleanup()

	// Add a CLI user to verify Bearer token auth still works alongside Discord OAuth.
	cliUser := &User{Name: "bot", Rights: []AccessRight{Create, Read}}
	if err := cliUser.SetToken("cli-secret"); err != nil {
		t.Fatalf("SetToken: %v", err)
	}
	cliUser, err := store.Users().New(cliUser)
	if err != nil {
		t.Fatalf("Users().New: %v", err)
	}

	svc, err := NewServiceWithConfig(store, AuthConfig{
		RequireAuth:         true,
		PublicURL:           "https://kort.example.com",
		DiscordClientID:     "cid",
		DiscordClientSecret: "csec",
		DiscordGuildID:      "999",
		discordAuthURL:      discordMock.URL + "/oauth2/authorize",
		discordTokenURL:     discordMock.URL + "/oauth2/token",
		discordAPIBase:      discordMock.URL + "/api/v10",
	})
	if err != nil {
		t.Fatalf("NewServiceWithConfig: %v", err)
	}
	mux := NewRouter(svc).Mux()

	// Password login endpoint must not be active when Discord is enabled.
	loginRec := httptest.NewRecorder()
	loginReq := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(`{"username":"bot","password":"cli-secret"}`))
	loginReq.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(loginRec, loginReq)
	if loginRec.Code == http.StatusOK {
		t.Fatalf("expected /login to be disabled when Discord is enabled, got 200")
	}

	// Bearer token still works for CLI/API users.
	bearerReq := httptest.NewRequest(http.MethodGet, "/polys", nil)
	bearerReq.Header.Set("Authorization", NewBearer(cliUser.UserID, "cli-secret"))
	bearerRec := httptest.NewRecorder()
	mux.ServeHTTP(bearerRec, bearerReq)
	if bearerRec.Code != http.StatusOK {
		t.Fatalf("expected Bearer auth to still work on /polys, got %d", bearerRec.Code)
	}
	if bearerRec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on gated /polys, got %q", bearerRec.Header().Get("Cache-Control"))
	}

	startOAuth := func() (string, *http.Cookie) {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/auth/discord", nil))
		if rec.Code != http.StatusFound {
			t.Fatalf("expected 302 from /auth/discord, got %d", rec.Code)
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store on /auth/discord, got %q", rec.Header().Get("Cache-Control"))
		}
		loc, err := url.Parse(rec.Header().Get("Location"))
		if err != nil {
			t.Fatalf("parse redirect: %v", err)
		}
		if loc.Query().Get("scope") != "identify guilds.members.read" {
			t.Fatalf("unexpected scopes: %q", loc.Query().Get("scope"))
		}
		if loc.Query().Get("redirect_uri") != "https://kort.example.com/auth/discord/callback" {
			t.Fatalf("unexpected redirect_uri: %q", loc.Query().Get("redirect_uri"))
		}
		if loc.Query().Get("code_challenge_method") != "S256" || loc.Query().Get("code_challenge") == "" {
			t.Fatalf("expected PKCE S256 challenge in authorize URL, got %q", loc.RawQuery)
		}
		expectedChallenge = loc.Query().Get("code_challenge")

		var stateCookie *http.Cookie
		for _, c := range rec.Result().Cookies() {
			if c.Name == oauthStateCookieName {
				stateCookie = c
			}
		}
		if stateCookie == nil || stateCookie.Value == "" || stateCookie.Value == loc.Query().Get("state") {
			t.Fatalf("expected signed state cookie distinct from raw state, got %+v", stateCookie)
		}
		return loc.Query().Get("state"), stateCookie
	}

	t.Run("rejects state mismatch", func(t *testing.T) {
		_, stateCookie := startOAuth()
		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state=wrong", nil)
		req.AddCookie(stateCookie)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Header().Get("Location") != "/?auth_error=invalid_state" {
			t.Fatalf("expected invalid_state redirect, got %q", rec.Header().Get("Location"))
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("expected Cache-Control: no-store on callback, got %q", rec.Header().Get("Cache-Control"))
		}
	})

	t.Run("rejects unsigned tossed state cookie", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state=attacker-state", nil)
		req.AddCookie(&http.Cookie{Name: oauthStateCookieName, Value: "attacker-state"})
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Header().Get("Location") != "/?auth_error=invalid_state" {
			t.Fatalf("expected invalid_state for unsigned cookie, got %q", rec.Header().Get("Location"))
		}
	})

	t.Run("does not log OAuth code or state in callback", func(t *testing.T) {
		var buf bytes.Buffer
		origOut := log.Writer()
		log.SetOutput(&buf)
		defer log.SetOutput(origOut)

		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=super-secret-code&state=super-secret-state", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if strings.Contains(buf.String(), "super-secret-code") || strings.Contains(buf.String(), "super-secret-state") {
			t.Fatalf("OAuth callback query leaked into logs: %s", buf.String())
		}
	})

	t.Run("rejects non-member of guild", func(t *testing.T) {
		memberStatus = http.StatusNotFound
		memberBody = `{"message":"Unknown Guild","code":10004}`

		state, stateCookie := startOAuth()
		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state="+url.QueryEscape(state), nil)
		req.AddCookie(stateCookie)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Header().Get("Location") != "/?auth_error=not_member" {
			t.Fatalf("expected not_member redirect, got %q", rec.Header().Get("Location"))
		}
		for _, c := range rec.Result().Cookies() {
			if c.Name == sessionCookieName && c.Value != "" {
				t.Fatalf("non-member should not receive session cookie")
			}
		}
	})

	t.Run("rejects pending guild member", func(t *testing.T) {
		memberStatus = http.StatusOK
		memberBody = `{"pending":true,"nick":"Newbie","user":{"id":"777","username":"newbie"}}`

		state, stateCookie := startOAuth()
		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state="+url.QueryEscape(state), nil)
		req.AddCookie(stateCookie)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Header().Get("Location") != "/?auth_error=not_member" {
			t.Fatalf("expected not_member redirect for pending member, got %q", rec.Header().Get("Location"))
		}
	})

	t.Run("provisions guild member and preserves rights across nick updates", func(t *testing.T) {
		memberStatus = http.StatusOK
		memberBody = `{"nick":"VikingNick","user":{"id":"424242","username":"viking","global_name":"Viking"}}`

		state, stateCookie := startOAuth()
		req := httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state="+url.QueryEscape(state), nil)
		req.AddCookie(stateCookie)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/" {
			t.Fatalf("expected redirect to /, got %d %q", rec.Code, rec.Header().Get("Location"))
		}

		var sessionCookie *http.Cookie
		for _, c := range rec.Result().Cookies() {
			if c.Name == sessionCookieName {
				sessionCookie = c
			}
		}
		if sessionCookie == nil || !sessionCookie.HttpOnly || !sessionCookie.Secure {
			t.Fatalf("expected HttpOnly+Secure session cookie, got %+v", sessionCookie)
		}

		// Session cookie works on /session and gated /polys.
		sessReq := httptest.NewRequest(http.MethodGet, "/session", nil)
		sessReq.AddCookie(sessionCookie)
		sessRec := httptest.NewRecorder()
		mux.ServeHTTP(sessRec, sessReq)
		var sess SessionResponse
		if err := json.NewDecoder(sessRec.Body).Decode(&sess); err != nil {
			t.Fatalf("decode /session: %v", err)
		}
		if sess.User == nil || sess.User.UserID != "discord:424242" || sess.User.Name != "VikingNick" || !sess.Discord {
			t.Fatalf("unexpected /session response: %+v", sess)
		}

		polysReq := httptest.NewRequest(http.MethodGet, "/polys", nil)
		polysReq.AddCookie(sessionCookie)
		polysRec := httptest.NewRecorder()
		mux.ServeHTTP(polysRec, polysReq)
		if polysRec.Code != http.StatusOK {
			t.Fatalf("expected 200 on gated /polys with Discord session cookie, got %d", polysRec.Code)
		}

		// Simulate admin granting Delete rights, then user re-logging in with a new nickname.
		u, err := store.Users().Get("discord:424242")
		if err != nil {
			t.Fatalf("Users().Get: %v", err)
		}
		u.Rights = append(u.Rights, Delete)
		if err := store.Users().Replace(u); err != nil {
			t.Fatalf("Users().Replace: %v", err)
		}

		memberBody = `{"nick":"","user":{"id":"424242","username":"viking","global_name":"Jarl"}}`
		state, stateCookie = startOAuth()
		req = httptest.NewRequest(http.MethodGet, "/auth/discord/callback?code=good-code&state="+url.QueryEscape(state), nil)
		req.AddCookie(stateCookie)
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Header().Get("Location") != "/" {
			t.Fatalf("expected redirect to / on re-login, got %q", rec.Header().Get("Location"))
		}

		updated, err := store.Users().Get("discord:424242")
		if err != nil {
			t.Fatalf("Users().Get after re-login: %v", err)
		}
		if updated.Name != "Jarl" {
			t.Fatalf("expected updated name Jarl, got %q", updated.Name)
		}
		if !updated.Can(Delete, "other-user") {
			t.Fatal("expected existing Delete right to be preserved on re-login")
		}
	})
}
