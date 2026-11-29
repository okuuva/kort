package app

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"log"
	"time"

	bolt "go.etcd.io/bbolt"
)

var (
	ErrNotFound = errors.New("not found")
	ErrNoBucket = errors.New("no bucket")
)

func Key(k string) []byte {
	return []byte(k)
}

type Store struct {
	db *bolt.DB
}

func (s *Store) Cleanup() {
	s.db.Close()
}

func (s *Store) Users() *Object[*User] {
	return &Object[*User]{
		db:     s.db,
		bucket: "users",
	}
}

func (s *Store) Polys() *Object[*Poly] {
	return &Object[*Poly]{
		db:     s.db,
		bucket: "polys",
	}
}

func (s *Store) GetOrCreateSecret(name string) ([]byte, error) {
	var secret []byte
	err := s.db.Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(Key("meta"))
		if err != nil {
			return err
		}
		if v := b.Get(Key(name)); len(v) > 0 {
			secret = append([]byte(nil), v...)
			return nil
		}
		secret = make([]byte, 32)
		if _, err := rand.Read(secret); err != nil {
			return err
		}
		return b.Put(Key(name), secret)
	})
	return secret, err
}

type storedSession struct {
	UserID string `json:"u"`
	Exp    int64  `json:"e"`
}

func (s *Store) PutSession(id, userID string, exp int64) error {
	now := time.Now().Unix()
	raw, err := json.Marshal(storedSession{UserID: userID, Exp: exp})
	if err != nil {
		return err
	}

	return s.db.Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(Key("sessions"))
		if err != nil {
			return err
		}
		var expired [][]byte
		_ = b.ForEach(func(k, v []byte) error {
			var rec storedSession
			if err := json.Unmarshal(v, &rec); err != nil || rec.Exp <= now {
				expired = append(expired, append([]byte(nil), k...))
			}
			return nil
		})
		for _, k := range expired {
			_ = b.Delete(k)
		}
		return b.Put(Key(id), raw)
	})
}

func (s *Store) HasSession(id, userID string, now int64) (bool, error) {
	var valid bool
	err := s.db.View(func(tx *bolt.Tx) error {
		b := tx.Bucket(Key("sessions"))
		if b == nil {
			return nil
		}
		v := b.Get(Key(id))
		if len(v) == 0 {
			return nil
		}
		var rec storedSession
		if err := json.Unmarshal(v, &rec); err != nil {
			return nil
		}
		valid = rec.UserID == userID && now < rec.Exp
		return nil
	})
	return valid, err
}

func (s *Store) DeleteSession(id string) error {
	return s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(Key("sessions"))
		if b == nil {
			return nil
		}
		return b.Delete(Key(id))
	})
}

func (s *Store) DeleteUserSessions(userID string) (int, error) {
	var count int
	err := s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(Key("sessions"))
		if b == nil {
			return nil
		}
		var toDelete [][]byte
		if err := b.ForEach(func(k, v []byte) error {
			if userID == "" {
				toDelete = append(toDelete, append([]byte(nil), k...))
				return nil
			}
			var rec storedSession
			if err := json.Unmarshal(v, &rec); err == nil && rec.UserID == userID {
				toDelete = append(toDelete, append([]byte(nil), k...))
			}
			return nil
		}); err != nil {
			return err
		}
		for _, k := range toDelete {
			if err := b.Delete(k); err != nil {
				return err
			}
			count++
		}
		return nil
	})
	return count, err
}

func NewStore(path string, buckets ...string) *Store {
	db, err := bolt.Open(path, 0o600, nil)
	if err != nil {
		log.Fatal(err)
	}

	if err := db.Update(func(tx *bolt.Tx) error {
		for i, name := range buckets {
			b, err := tx.CreateBucketIfNotExists(Key(name))
			if err != nil {
				return err
			}
			log.Printf("(%d/%d) %s: %d key-value pairs", i+1, len(buckets), name, b.Stats().KeyN)
		}
		return nil
	}); err != nil {
		log.Fatalf("unable to set up points DB: %v", err)
	}

	return &Store{db: db}
}
