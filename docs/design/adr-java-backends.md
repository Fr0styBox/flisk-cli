# ADR: Java backends with Quarkus and Spring Boot

**Status:** Proposed. Accepted when the pull request that adds this file is merged.
**Date:** 2026-12-27

## Context

`flisk resource --type backend` can write a backend in Bun, Node.js, Python, Go, Rust and Rattle. It cannot write one in Java. A Java team has to bring its own Dockerfile, and `flisk tool add spring boot` only prints manual steps.

Two Java frameworks are asked for: Quarkus, and Spring Boot, the one most Java teams already know. Every other language that owns its runtime has exactly one framework, so nothing in Flisk today says how a second one is chosen or stored.

Checked on 2026-12-27:

| | Version | Free support ends | Java |
| --- | --- | --- | --- |
| Quarkus LTS | 3.40 | 2027-09-30 | 21 works, checked with a built and started service |
| Quarkus | 4.0 | 2027-01-01 | 21 or newer |
| Spring Boot | 4.2 | 2027-12-31 | 17 to 27 |
| Eclipse Temurin (the JDK images) | 21 LTS | 2031-09-30 | |

Sources: [Quarkus](https://endoflife.date/quarkus-framework), [Spring Boot](https://endoflife.date/spring-boot) and [Temurin](https://endoflife.date/eclipse-temurin) support dates, the [Quarkus 4.0 release](https://quarkus.io/blog/quarkus-4-0-released/) and the [Spring Boot 4.2 requirements](https://docs.spring.io/spring-boot/4.2/system-requirements.html).

## Decision

1. Add one language, `java`. Quarkus is its default framework and Spring Boot is the other choice.

   | Command | Writes | Stored in `service.json` |
   | --- | --- | --- |
   | `--language java` or `--framework quarkus` | Quarkus | `language: java` |
   | `--framework spring-boot`, with or without `--language java` | Spring Boot | `language: java`, `framework: spring-boot` |

2. Bun with Hono stays the default backend. Nothing changes for a project that does not ask for Java.
3. Use Java 21, Quarkus 3.40 LTS and Spring Boot 4.2. The scaffold pins exact versions, so a new project builds the same way every time.
4. Build with Maven. The user needs neither Java nor Maven installed for `flisk up`: the image has both.
5. Both frameworks build one runnable file, `target/app.jar`. The engine therefore needs one Dockerfile for Java, not one for each framework.
6. Both keep the contract every backend has: `GET /health`, the port from `PORT`, and calls from a browser allowed only from `*.localhost` pages, as in the other backends.
7. Until reload on save is built, saving a file rebuilds the image, as for Rust. Reload comes later behind `dev.liveReload`, the switch Go already has.
8. Ship in this order, each in its own pull request: Quarkus, Spring Boot, reload on save, then Java for workers, agents and MCP servers.

## Consequences

- A Java team gets a running service from one command.
- The first image build downloads Maven's packages, so it is slower than the other languages. A build cache keeps them for the next build.
- An edit costs an image rebuild until reload on save exists.
- Flisk has to move the pinned versions. Quarkus 3.40 LTS loses support in September 2027, so the move to the next LTS has to happen before then.
- The backend-language guide has to explain how a language offers more than one framework.
- The building-block count in the README grows by three: one language and two API frameworks.

## Not chosen

- **Spring Boot as the default.** It is better known, but the request was for something better than Spring first, with Spring beside it.
- **Quarkus 4.0.** It is newer, but its support ends days after this decision.
- **Two languages, `quarkus` and `spring`.** They are both Java, with the same image and build tool. Two ids would copy everything and hide that.
- **A native binary with GraalVM.** It starts faster, but building one is slow and needs much more memory. That is the wrong trade for a loop where every edit rebuilds.
- **Gradle.** Both frameworks support it. A second build tool doubles the templates and the tests for no new ability.
- **Downloading a starter from code.quarkus.io or start.spring.io.** The result changes without a Flisk release and needs those sites to be up. The two bring-your-own examples keep doing it.
