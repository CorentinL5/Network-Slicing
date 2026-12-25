FROM quay.io/keycloak/keycloak:26.6@sha256:0aae0de7fca85525f727d3354df17896092de8bb26ae4c12d89c77e5df8cbce4
ENV KC_DB=postgres
RUN /opt/keycloak/bin/kc.sh build --db=postgres
COPY --chown=1000:0 Deployment/realm/network-studio-realm.json /opt/keycloak/data/import/network-studio-realm.json
COPY --chown=1000:0 Deployment/keycloak-entry.sh /opt/keycloak/keycloak-entry.sh
USER 1000
ENTRYPOINT ["/bin/bash", "/opt/keycloak/keycloak-entry.sh"]
