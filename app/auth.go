package app

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/urfave/cli/v2"
)

const (
	sessionCookieName    = "kort_session"
	oauthStateCookieName = "kort_oauth_state"
	// shortcut: guild membership is verified at login; sessions expire after 24h unless revoked via logout or CLI.
	sessionTTL             = 24 * time.Hour
	oauthStateTTL          = 10 * time.Minute
	minSessionSecretLen    = 32
	sessionMACPrefix       = "sess:"
	oauthStateMACPrefix    = "oauth:"
	defaultDiscordAuthURL  = "https://discord.com/oauth2/authorize"
	defaultDiscordTokenURL = "https://discord.com/api/oauth2/token"
	defaultDiscordAPIBase  = "https://discord.com/api/v10"
	SessionContextKey      = ContextKey("session")
)

var (
	errNotGuildMember = errors.New("not a member of required guild")
	errInvalidSession = errors.New("invalid session")
)

type AuthConfig struct {
	RequireAuth         bool
	SessionSecret       string
	PublicURL           string
	DiscordClientID     string
	DiscordClientSecret string
	DiscordGuildID      string

	discordAuthURL  string
	discordTokenURL string
	discordAPIBase  string
}

func (c AuthConfig) DiscordEnabled() bool {
	return c.DiscordClientID != "" || c.DiscordClientSecret != "" || c.DiscordGuildID != ""
}

func (c AuthConfig) Validate() error {
	if c.SessionSecret != "" && len(c.SessionSecret) < minSessionSecretLen {
		return fmt.Errorf("session-secret must be at least %d bytes", minSessionSecretLen)
	}

	if c.PublicURL != "" {
		u, err := url.Parse(c.PublicURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return fmt.Errorf("invalid public-url %q: must be an http(s) URL with a host", c.PublicURL)
		}
	}

	if !c.DiscordEnabled() {
		return nil
	}

	var missing []string
	if c.DiscordClientID == "" {
		missing = append(missing, "discord-client-id")
	}
	if c.DiscordClientSecret == "" {
		missing = append(missing, "discord-client-secret")
	}
	if c.DiscordGuildID == "" {
		missing = append(missing, "discord-guild-id")
	}
	if c.PublicURL == "" {
		missing = append(missing, "public-url")
	}
	if len(missing) > 0 {
		return fmt.Errorf("incomplete discord auth config, missing: %s", strings.Join(missing, ", "))
	}

	return nil
}

func (c AuthConfig) discordRedirectURI() string {
	return strings.TrimRight(c.PublicURL, "/") + "/auth/discord/callback"
}

func (c AuthConfig) publicOrigin() string {
	if c.PublicURL == "" {
		return ""
	}
	u, err := url.Parse(c.PublicURL)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return normalizeOrigin(u.Scheme, u.Host)
}

func normalizeOrigin(scheme, host string) string {
	scheme = strings.ToLower(scheme)
	host = strings.ToLower(host)
	if scheme == "https" {
		host = strings.TrimSuffix(host, ":443")
	} else if scheme == "http" {
		host = strings.TrimSuffix(host, ":80")
	}
	return scheme + "://" + host
}

func (c AuthConfig) authURL() string {
	if c.discordAuthURL != "" {
		return c.discordAuthURL
	}
	return defaultDiscordAuthURL
}

func (c AuthConfig) tokenURL() string {
	if c.discordTokenURL != "" {
		return c.discordTokenURL
	}
	return defaultDiscordTokenURL
}

func (c AuthConfig) apiBase() string {
	if c.discordAPIBase != "" {
		return strings.TrimRight(c.discordAPIBase, "/")
	}
	return defaultDiscordAPIBase
}

type sessionPayload struct {
	UserID    string `json:"u"`
	SessionID string `json:"j"`
	Exp       int64  `json:"e"`
}

type oauthStatePayload struct {
	State    string `json:"s"`
	Verifier string `json:"v"`
	Exp      int64  `json:"e"`
}

type SessionResponse struct {
	User        *User `json:"user"`
	Discord     bool  `json:"discord"`
	RequireAuth bool  `json:"requireAuth"`
}

func randomToken(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func (s *Service) signPayload(prefix string, v any) (string, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return "", err
	}

	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, s.sessionSecret)
	mac.Write([]byte(prefix))
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payload + "." + sig, nil
}

func (s *Service) verifyPayload(prefix, value string, out any) error {
	payload, sig, ok := strings.Cut(value, ".")
	if !ok || payload == "" || sig == "" {
		return errInvalidSession
	}

	gotSig, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return errInvalidSession
	}

	mac := hmac.New(sha256.New, s.sessionSecret)
	mac.Write([]byte(prefix))
	mac.Write([]byte(payload))
	if !hmac.Equal(gotSig, mac.Sum(nil)) {
		return errInvalidSession
	}

	raw, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return errInvalidSession
	}

	if err := json.Unmarshal(raw, out); err != nil {
		return errInvalidSession
	}
	return nil
}

func (s *Service) createSession(userID string, exp time.Time) (string, sessionPayload, error) {
	sid, err := randomToken(16)
	if err != nil {
		return "", sessionPayload{}, err
	}
	p := sessionPayload{
		UserID:    userID,
		SessionID: sid,
		Exp:       exp.Unix(),
	}
	if err := s.store.PutSession(p.SessionID, p.UserID, p.Exp); err != nil {
		return "", sessionPayload{}, err
	}
	val, err := s.signPayload(sessionMACPrefix, p)
	if err != nil {
		return "", sessionPayload{}, err
	}
	return val, p, nil
}

func (s *Service) verifySession(value string) (sessionPayload, error) {
	var p sessionPayload
	if err := s.verifyPayload(sessionMACPrefix, value, &p); err != nil {
		return sessionPayload{}, errInvalidSession
	}
	now := time.Now().Unix()
	if p.UserID == "" || p.SessionID == "" || now >= p.Exp {
		return sessionPayload{}, errInvalidSession
	}

	ok, err := s.store.HasSession(p.SessionID, p.UserID, now)
	if err != nil || !ok {
		return sessionPayload{}, errInvalidSession
	}

	return p, nil
}

func isForwardedHTTPS(r *http.Request) bool {
	proto := r.Header.Get("X-Forwarded-Proto")
	if proto == "" {
		return false
	}
	first, _, _ := strings.Cut(proto, ",")
	return strings.EqualFold(strings.TrimSpace(first), "https")
}

func (s *Service) isSecureCookie(r *http.Request) bool {
	return strings.HasPrefix(strings.ToLower(s.cfg.PublicURL), "https://") ||
		r.TLS != nil ||
		isForwardedHTTPS(r)
}

func (s *Service) setSessionCookie(w http.ResponseWriter, r *http.Request, userID string) error {
	val, _, err := s.createSession(userID, time.Now().Add(sessionTTL))
	if err != nil {
		return err
	}

	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    val,
		Path:     "/",
		MaxAge:   int(sessionTTL.Seconds()),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.isSecureCookie(r),
	})
	return nil
}

func (s *Service) clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.isSecureCookie(r),
	})
}

func (s *Service) authenticateRequest(r *http.Request) (*User, *sessionPayload, error) {
	if h := r.Header.Get("Authorization"); h != "" {
		b, err := DecodeBearer(h)
		if err != nil {
			return nil, nil, errors.New("bearer token invalid format")
		}

		u, err := s.store.Users().Get(b.UserID)
		if err != nil {
			return nil, nil, errors.New("no such user")
		}

		if err := u.VerifyToken(b.Token); err != nil {
			return nil, nil, errors.New("token invalid")
		}

		return u, nil, nil
	}

	c, err := r.Cookie(sessionCookieName)
	if err != nil {
		return nil, nil, errors.New("missing authorization")
	}

	sess, err := s.verifySession(c.Value)
	if err != nil {
		return nil, nil, errors.New("session invalid")
	}

	u, err := s.store.Users().Get(sess.UserID)
	if err != nil {
		return nil, nil, errors.New("no such user")
	}

	return u, &sess, nil
}

func (s *Service) noStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

func (s *Service) expectedOrigin(r *http.Request) string {
	if o := s.cfg.publicOrigin(); o != "" {
		return o
	}
	if r.Host == "" {
		return ""
	}
	scheme := "http"
	if s.isSecureCookie(r) {
		scheme = "https"
	}
	return normalizeOrigin(scheme, r.Host)
}

func (s *Service) requireSameOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}

		if r.Header.Get("Authorization") != "" {
			next.ServeHTTP(w, r)
			return
		}

		if sfs := r.Header.Get("Sec-Fetch-Site"); sfs != "" &&
			!strings.EqualFold(sfs, "same-origin") &&
			!strings.EqualFold(sfs, "none") {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}

		expected := s.expectedOrigin(r)
		if origin := r.Header.Get("Origin"); origin != "" {
			u, err := url.Parse(origin)
			if err != nil || u.Scheme == "" || u.Host == "" || expected == "" || normalizeOrigin(u.Scheme, u.Host) != expected {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
		} else if ref := r.Header.Get("Referer"); ref != "" {
			u, err := url.Parse(ref)
			if err != nil || u.Scheme == "" || u.Host == "" || expected == "" || normalizeOrigin(u.Scheme, u.Host) != expected {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
		}

		next.ServeHTTP(w, r)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// oauthLogger omits query parameters so OAuth codes and states are never written to logs.
func (s *Service) oauthLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		log.Printf("%s %s %d %s", r.Method, r.URL.Path, rec.status, time.Since(start))
	})
}

type rateLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	hits   map[string][]time.Time
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{
		limit:  limit,
		window: window,
		hits:   make(map[string][]time.Time),
	}
}

func (l *rateLimiter) allow(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	cutoff := now.Add(-l.window)
	if len(l.hits) > 1024 {
		for k, ts := range l.hits {
			kept := ts[:0]
			for _, t := range ts {
				if t.After(cutoff) {
					kept = append(kept, t)
				}
			}
			if len(kept) == 0 {
				delete(l.hits, k)
			} else {
				l.hits[k] = kept
			}
		}
	}

	ts := l.hits[key]
	kept := ts[:0]
	for _, t := range ts {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= l.limit {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	return true
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (s *Service) limitAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.authLimiter.allow(clientIP(r), time.Now()) {
			w.Header().Set("Retry-After", "60")
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Service) limitDiscord(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		now := time.Now()
		if !s.authLimiter.allow(clientIP(r), now) || !s.discordLimiter.allow("global", now) {
			w.Header().Set("Retry-After", "60")
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Service) registerSessionStream(sessionID string, cancel context.CancelFunc) func() {
	s.streamsMu.Lock()
	s.streamSeq++
	id := s.streamSeq
	if s.streams[sessionID] == nil {
		s.streams[sessionID] = make(map[uint64]context.CancelFunc)
	}
	s.streams[sessionID][id] = cancel
	s.streamsMu.Unlock()

	return func() {
		s.streamsMu.Lock()
		if m := s.streams[sessionID]; m != nil {
			delete(m, id)
			if len(m) == 0 {
				delete(s.streams, sessionID)
			}
		}
		s.streamsMu.Unlock()
	}
}

func (s *Service) cancelSessionStreams(sessionID string) {
	s.streamsMu.Lock()
	m := s.streams[sessionID]
	delete(s.streams, sessionID)
	s.streamsMu.Unlock()

	for _, cancel := range m {
		cancel()
	}
}

func (s *Service) streamEvents(w http.ResponseWriter, r *http.Request) {
	sess, ok := r.Context().Value(SessionContextKey).(*sessionPayload)
	if !ok || sess == nil {
		s.events.ServeHTTP(w, r)
		return
	}

	ctx, cancel := context.WithDeadline(r.Context(), time.Unix(sess.Exp, 0))
	unregister := s.registerSessionStream(sess.SessionID, cancel)
	defer func() {
		unregister()
		cancel()
	}()

	s.events.ServeHTTP(w, r.WithContext(ctx))
}

func (s *Service) session(w http.ResponseWriter, r *http.Request) {
	u, _, _ := s.authenticateRequest(r)
	s.encode(w, SessionResponse{
		User:        u,
		Discord:     s.cfg.DiscordEnabled(),
		RequireAuth: s.cfg.RequireAuth,
	}, nil)
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookieName); err == nil {
		var p sessionPayload
		if err := s.verifyPayload(sessionMACPrefix, c.Value, &p); err == nil && p.SessionID != "" {
			if err := s.store.DeleteSession(p.SessionID); err != nil {
				log.Printf("failed to revoke session: %v", err)
			}
			s.cancelSessionStreams(p.SessionID)
		}
	}
	s.clearSessionCookie(w, r)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) discordLogin(w http.ResponseWriter, r *http.Request) {
	state, err := randomToken(32)
	if err != nil {
		s.error(w, err)
		return
	}
	verifier, err := randomToken(32)
	if err != nil {
		s.error(w, err)
		return
	}
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])

	cookieVal, err := s.signPayload(oauthStateMACPrefix, oauthStatePayload{
		State:    state,
		Verifier: verifier,
		Exp:      time.Now().Add(oauthStateTTL).Unix(),
	})
	if err != nil {
		s.error(w, err)
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     oauthStateCookieName,
		Value:    cookieVal,
		Path:     "/auth/discord/callback",
		MaxAge:   int(oauthStateTTL.Seconds()),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.isSecureCookie(r),
	})

	q := url.Values{
		"client_id":             {s.cfg.DiscordClientID},
		"redirect_uri":          {s.cfg.discordRedirectURI()},
		"response_type":         {"code"},
		"scope":                 {"identify guilds.members.read"},
		"state":                 {state},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
	}

	http.Redirect(w, r, s.cfg.authURL()+"?"+q.Encode(), http.StatusFound)
}

func (s *Service) discordCallback(w http.ResponseWriter, r *http.Request) {
	// Always consume the one-time OAuth state cookie.
	http.SetCookie(w, &http.Cookie{
		Name:     oauthStateCookieName,
		Value:    "",
		Path:     "/auth/discord/callback",
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.isSecureCookie(r),
	})

	if r.URL.Query().Get("error") != "" {
		http.Redirect(w, r, "/?auth_error=cancelled", http.StatusFound)
		return
	}

	state := r.URL.Query().Get("state")
	stateCookie, err := r.Cookie(oauthStateCookieName)
	var oauthState oauthStatePayload
	if err != nil ||
		state == "" ||
		s.verifyPayload(oauthStateMACPrefix, stateCookie.Value, &oauthState) != nil ||
		time.Now().Unix() >= oauthState.Exp ||
		oauthState.Verifier == "" ||
		subtle.ConstantTimeCompare([]byte(state), []byte(oauthState.State)) != 1 {
		http.Redirect(w, r, "/?auth_error=invalid_state", http.StatusFound)
		return
	}

	code := r.URL.Query().Get("code")
	if code == "" {
		http.Redirect(w, r, "/?auth_error=failed", http.StatusFound)
		return
	}

	accessToken, err := s.exchangeDiscordCode(r.Context(), code, oauthState.Verifier)
	if err != nil {
		log.Printf("discord token exchange failed: %v", err)
		http.Redirect(w, r, "/?auth_error=failed", http.StatusFound)
		return
	}

	discordID, displayName, err := s.fetchDiscordGuildMember(r.Context(), accessToken)
	if errors.Is(err, errNotGuildMember) {
		http.Redirect(w, r, "/?auth_error=not_member", http.StatusFound)
		return
	}
	if err != nil {
		log.Printf("discord guild member lookup failed: %v", err)
		http.Redirect(w, r, "/?auth_error=failed", http.StatusFound)
		return
	}

	u, err := s.upsertDiscordUser(discordID, displayName)
	if err != nil {
		log.Printf("failed to save discord user %s: %v", discordID, err)
		http.Redirect(w, r, "/?auth_error=failed", http.StatusFound)
		return
	}

	if err := s.setSessionCookie(w, r, u.UserID); err != nil {
		log.Printf("failed to set session cookie: %v", err)
		http.Redirect(w, r, "/?auth_error=failed", http.StatusFound)
		return
	}

	http.Redirect(w, r, "/", http.StatusFound)
}

func (s *Service) exchangeDiscordCode(ctx context.Context, code, verifier string) (string, error) {
	form := url.Values{
		"client_id":     {s.cfg.DiscordClientID},
		"client_secret": {s.cfg.DiscordClientSecret},
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"code_verifier": {verifier},
		"redirect_uri":  {s.cfg.discordRedirectURI()},
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.tokenURL(), strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return "", fmt.Errorf("token endpoint returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tok); err != nil {
		return "", err
	}
	if tok.AccessToken == "" {
		return "", errors.New("empty access token")
	}

	return tok.AccessToken, nil
}

func (s *Service) fetchDiscordGuildMember(ctx context.Context, accessToken string) (string, string, error) {
	endpoint := fmt.Sprintf("%s/users/@me/guilds/%s/member", s.cfg.apiBase(), url.PathEscape(s.cfg.DiscordGuildID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusForbidden {
		return "", "", errNotGuildMember
	}
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return "", "", fmt.Errorf("guild member endpoint returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var member struct {
		Nick    string `json:"nick"`
		Pending bool   `json:"pending"`
		User    *struct {
			ID         string `json:"id"`
			Username   string `json:"username"`
			GlobalName string `json:"global_name"`
		} `json:"user"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&member); err != nil {
		return "", "", err
	}
	if member.Pending {
		return "", "", errNotGuildMember
	}
	if member.User == nil || member.User.ID == "" {
		return "", "", errors.New("missing user object in guild member response")
	}

	name := strings.TrimSpace(member.Nick)
	if name == "" {
		name = strings.TrimSpace(member.User.GlobalName)
	}
	if name == "" {
		name = strings.TrimSpace(member.User.Username)
	}
	if name == "" {
		name = member.User.ID
	}

	return member.User.ID, name, nil
}

func (s *Service) upsertDiscordUser(discordID, displayName string) (*User, error) {
	uid := "discord:" + discordID
	u, err := s.store.Users().Get(uid)
	if errors.Is(err, ErrNotFound) {
		u = &User{
			UserID:  uid,
			Name:    displayName,
			Created: time.Now(),
			Rights: []AccessRight{
				Create,
				Read,
			},
		}
		return u, s.store.Users().Replace(u)
	}
	if err != nil {
		return nil, err
	}

	if u.Name != displayName {
		u.Name = displayName
		if err := s.store.Users().Replace(u); err != nil {
			return nil, err
		}
	}
	return u, nil
}

func RevokeSessions() *cli.Command {
	return &cli.Command{
		Name:        "revoke-sessions",
		Description: "revoke active browser sessions for a user or all users",
		Flags: []cli.Flag{
			&cli.StringFlag{Name: "id", Usage: "user ID whose sessions should be revoked"},
			&cli.BoolFlag{Name: "all", Usage: "revoke sessions for all users"},
		},
		Action: func(c *cli.Context) error {
			id := c.String("id")
			all := c.Bool("all")
			if (id == "" && !all) || (id != "" && all) {
				return errors.New("specify either --id <user-id> or --all")
			}

			store := NewStore(c.String("db"), "users", "polys")
			defer store.Cleanup()

			n, err := store.DeleteUserSessions(id)
			if err != nil {
				return err
			}
			fmt.Printf("Revoked %d session(s)\n", n)
			return nil
		},
	}
}
