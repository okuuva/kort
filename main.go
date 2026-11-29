package main

import (
	"log"
	"net/http"
	"os"

	"github.com/bmhatfield/kort/app"
	"github.com/urfave/cli/v2"
)

func main() {
	app := &cli.App{
		Name:        "kort",
		Description: "kort is the poly server for the kort app",
		Flags: []cli.Flag{
			&cli.StringFlag{Name: "listen", Value: "127.0.0.1:3000", Usage: "address to listen on"},
			&cli.StringFlag{Name: "db", Value: "points.db", Usage: "database file"},
			&cli.BoolFlag{Name: "require-auth", EnvVars: []string{"KORT_REQUIRE_AUTH"}, Usage: "require authentication to view map data and live events"},
			&cli.StringFlag{Name: "session-secret", EnvVars: []string{"KORT_SESSION_SECRET"}, Usage: "secret for signing session cookies (at least 32 bytes; generated and saved in DB if omitted)"},
			&cli.StringFlag{Name: "public-url", EnvVars: []string{"KORT_PUBLIC_URL"}, Usage: "public base URL for OAuth callbacks, Secure cookies, and CSRF origin checks (e.g. https://kort.example.com)"},
			&cli.StringFlag{Name: "discord-client-id", EnvVars: []string{"KORT_DISCORD_CLIENT_ID"}, Usage: "Discord OAuth2 client ID"},
			&cli.StringFlag{Name: "discord-client-secret", EnvVars: []string{"KORT_DISCORD_CLIENT_SECRET"}, Usage: "Discord OAuth2 client secret"},
			&cli.StringFlag{Name: "discord-guild-id", EnvVars: []string{"KORT_DISCORD_GUILD_ID"}, Usage: "Discord server (guild) ID required for login"},
		},
		Commands: []*cli.Command{
			app.AddUser(),
			app.EditPermissions(),
			app.RevokeSessions(),
		},
		Action: func(c *cli.Context) error {
			store := app.NewStore(c.String("db"), "users", "polys")
			defer store.Cleanup()

			svc, err := app.NewServiceWithConfig(store, app.AuthConfig{
				RequireAuth:         c.Bool("require-auth"),
				SessionSecret:       c.String("session-secret"),
				PublicURL:           c.String("public-url"),
				DiscordClientID:     c.String("discord-client-id"),
				DiscordClientSecret: c.String("discord-client-secret"),
				DiscordGuildID:      c.String("discord-guild-id"),
			})
			if err != nil {
				return err
			}

			router := app.NewRouter(svc)

			log.Printf("Listening on %s...", c.String("listen"))
			return http.ListenAndServe(c.String("listen"), router.Mux())
		},
	}

	if err := app.Run(os.Args); err != nil {
		log.Fatal(err)
	}
}
