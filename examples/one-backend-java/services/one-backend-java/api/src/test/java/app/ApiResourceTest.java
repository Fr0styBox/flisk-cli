package app;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

@QuarkusTest
class ApiResourceTest {

    @Test
    void healthReportsOk() {
        given().get("/health").then()
                .statusCode(200)
                .contentType(ContentType.JSON)
                .body("status", equalTo("ok"))
                .body("service", equalTo("api-backend"));
    }

    @Test
    void rootReportsServiceMetadata() {
        given().get("/").then()
                .statusCode(200)
                .contentType(ContentType.JSON)
                .body("service", equalTo("api-backend"))
                .body("version", equalTo("1.0.0"))
                .body("endpoints", contains("/health"));
    }

    @Test
    void onlyLocalFrontendsMayCallFromABrowser() {
        String local = "http://app.shop.localhost:8080";
        given().header("Origin", local).get("/health").then()
                .statusCode(200)
                .header("Access-Control-Allow-Origin", equalTo(local));

        given().header("Origin", "https://localhost.example.com").get("/health").then()
                .header("Access-Control-Allow-Origin", nullValue());
    }
}
