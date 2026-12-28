package app;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import java.util.List;

@Path("/")
public class ApiResource {

    public record Info(String service, String version, List<String> endpoints) {}

    public record Health(String status, String service) {}

    @GET
    public Info root() {
        return new Info("api-backend", "1.0.0", List.of("/health"));
    }

    // Health check: Flisk uses this endpoint to check service health
    @GET
    @Path("health")
    public Health health() {
        return new Health("ok", "api-backend");
    }
}
