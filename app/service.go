package app

import (
	"context"
	"encoding/json"
	"log"
	"mime"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/bmhatfield/sse"
	"github.com/go-chi/chi/v5"
)

type ContextKey string

const (
	UserContextKey ContextKey = "user"
	PointStream    string     = "points"
)

type Service struct {
	store          *Store
	events         *sse.EventServer
	cfg            AuthConfig
	sessionSecret  []byte
	httpClient     *http.Client
	streamsMu      sync.Mutex
	streamSeq      uint64
	streams        map[string]map[uint64]context.CancelFunc
	authLimiter    *rateLimiter
	discordLimiter *rateLimiter
}

func (s *Service) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, sess, err := s.authenticateRequest(r)
		if err != nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		ctx := context.WithValue(r.Context(), UserContextKey, u)
		if sess != nil {
			ctx = context.WithValue(ctx, SessionContextKey, sess)
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

type LoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type LoginResponse struct {
	User *User `json:"user"`
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	var req LoginRequest
	if !s.decodeJSON(w, r, &req) {
		return
	}

	if req.Username == "" || req.Password == "" {
		http.Error(w, "invalid username or password", http.StatusUnauthorized)
		return
	}

	users, err := s.store.Users().List()
	if err != nil {
		s.error(w, err)
		return
	}

	for _, u := range users {
		if u.Name == req.Username && u.VerifyToken(req.Password) == nil {
			if err := s.setSessionCookie(w, r, u.UserID); err != nil {
				s.error(w, err)
				return
			}
			s.encode(w, LoginResponse{
				User: u,
			}, nil)
			return
		}
	}

	http.Error(w, "invalid username or password", http.StatusUnauthorized)
}

func (s *Service) encode(w http.ResponseWriter, v any, err error) {
	if err != nil {
		s.error(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	s.error(w, json.NewEncoder(w).Encode(v))
}

func (s *Service) decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if r.Header.Get("Authorization") == "" {
		mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || mediaType != "application/json" {
			http.Error(w, "content type must be application/json", http.StatusUnsupportedMediaType)
			return false
		}
	}
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return false
	}
	return true
}

func (s *Service) error(w http.ResponseWriter, err error) {
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func (s *Service) getUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "userId")
	u, err := s.store.Users().Get(id)
	s.encode(w, u, err)
}

func (s *Service) getUsers(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	log.Printf("getUsers authorized for %q (id: %s)", user.Name, user.ID())

	u, err := s.store.Users().List()
	s.encode(w, u, err)
}

func (s *Service) getPoly(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "polyId")
	t, err := s.store.Polys().Get(id)
	s.encode(w, t, err)
}

func (s *Service) newPoly(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var up NewPolyData
	if !s.decodeJSON(w, r, &up) {
		return
	}

	uid := user.UserID
	if up.UserID != "" && user.Can(Create, up.UserID) {
		uid = up.UserID
	}

	t := NewPoly(up, uid)
	t, err := s.store.Polys().New(t)
	s.encode(w, Identifier{ID: t.PolyID}, err)
}

func (s *Service) deletePoly(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	id := chi.URLParam(r, "polyId")
	p, err := s.store.Polys().Get(id)
	if err != nil {
		s.error(w, err)
		return
	}

	if !user.Can(Delete, p.UserID) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	if err := s.store.Polys().Delete(p.PolyID); err != nil {
		s.error(w, err)
		return
	}
}

func (s *Service) getPolys(w http.ResponseWriter, r *http.Request) {
	t, err := s.store.Polys().List()
	s.encode(w, t, err)
}

func (s *Service) deletePoint(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	id := chi.URLParam(r, "polyId")
	offset, err := strconv.Atoi(chi.URLParam(r, "offset"))
	if err != nil {
		s.error(w, err)
		return
	}

	p, err := s.store.Polys().Get(id)
	if err != nil {
		s.error(w, err)
		return
	}

	if !user.Can(Update, p.UserID) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	p.Delete(offset)
	if err := s.store.Polys().Replace(p); err != nil {
		s.error(w, err)
		return
	}
}

func (s *Service) addPoints(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	id := chi.URLParam(r, "polyId")

	var pts Points
	if !s.decodeJSON(w, r, &pts) {
		return
	}

	p, err := s.store.Polys().Get(id)
	if err != nil {
		s.error(w, err)
		return
	}

	if !user.Can(Update, p.UserID) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	p.Add(pts...)
	if err := s.store.Polys().Replace(p); err != nil {
		s.error(w, err)
		return
	}
}

func (s *Service) pingPoint(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(UserContextKey).(*User)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var pts Points
	if !s.decodeJSON(w, r, &pts) {
		return
	}

	for _, pt := range pts {
		event, err := sse.JSONEvent(EventPing, PingEvent{
			UserID: user.UserID,
			Point:  pt,
		})
		if err != nil {
			log.Printf("failed to create JSONEvent for Ping: %s", err)
		}

		if err := s.events.Broadcast(PointStream, event); err != nil {
			log.Printf("failed to broadcast: %s", err)
		}
	}

	w.WriteHeader(http.StatusOK)
}

func (s *Service) logActiveStreams(d time.Duration) {
	ticker := time.NewTicker(d)
	for range ticker.C {
		stats := s.events.Stats()

		if !stats.Empty() {
			log.Printf("%+v", stats)
		}
	}
}

func NewService(store *Store) *Service {
	svc, err := NewServiceWithConfig(store, AuthConfig{})
	if err != nil {
		log.Fatal(err)
	}
	return svc
}

func NewServiceWithConfig(store *Store, cfg AuthConfig) (*Service, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}

	if cfg.DiscordEnabled() && !cfg.RequireAuth {
		log.Printf("WARNING: Discord auth is enabled without --require-auth; /polys and /events remain publicly readable")
	}

	var secret []byte
	if cfg.SessionSecret != "" {
		secret = []byte(cfg.SessionSecret)
	} else {
		var err error
		secret, err = store.GetOrCreateSecret("session_secret")
		if err != nil {
			return nil, err
		}
	}

	events := sse.NewEventServer()
	events.Create(PointStream)

	svc := &Service{
		store:          store,
		events:         events,
		cfg:            cfg,
		sessionSecret:  secret,
		httpClient:     &http.Client{Timeout: 10 * time.Second},
		streams:        make(map[string]map[uint64]context.CancelFunc),
		authLimiter:    newRateLimiter(20, time.Minute),
		discordLimiter: newRateLimiter(30, time.Minute),
	}
	go svc.logActiveStreams(1 * time.Minute)

	return svc, nil
}
