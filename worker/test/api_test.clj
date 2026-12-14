#!/usr/bin/env bb
;; Yingrig Sangha server checks. Calls every address of API.md against the local server
;; (wrangler dev --local --port 8787 --test-scheduled) and prints one line per check.
;; Run from the worker folder:  bb test/api_test.clj   (or pass another base address as the first argument)

(require '[babashka.http-client :as http]
         '[cheshire.core :as json]
         '[clojure.string :as str]
         '[babashka.fs :as fs])

(def base (or (first *command-line-args*) "http://127.0.0.1:8787"))
(def run-id (str (System/currentTimeMillis)))
(def admin-email "lotus@example.org")
(def admin-password "lotus-1111-sangha")
(def site-origin "http://localhost:5555")
(def no-redirect (http/client {:follow-redirects :never}))

(def results (atom []))
(def lines (atom []))

(defn out! [s] (println s) (swap! lines conj s))

(defn check [label ok? & [detail]]
  (let [pass (boolean ok?)]
    (swap! results conj pass)
    (out! (str (if pass "PASS " "FAIL ") label (when (and (not pass) detail) (str "  -- " detail))))
    pass))

(defn call
  ([method path] (call method path {}))
  ([method path {:keys [token body raw headers]}]
   (let [resp (http/request (cond-> {:method method
                                     :uri (str base path)
                                     :client no-redirect
                                     :throw false
                                     :headers (merge {"origin" site-origin}
                                                     (when token {"authorization" (str "Bearer " token)})
                                                     (when body {"content-type" "application/json"})
                                                     headers)}
                              body (assoc :body (json/generate-string body))
                              raw (assoc :body raw)))
         ctype (get-in resp [:headers "content-type"] "")]
     (assoc resp :json (when (str/includes? ctype "json")
                         (try (json/parse-string (:body resp) true) (catch Exception _ nil)))))))

(defn j [resp] (:json resp))
(defn ok-json? [resp] (and (= 200 (:status resp)) (true? (:ok (j resp)))))
(defn short [resp] (str (:status resp) " " (subs (str (:body resp)) 0 (min 240 (count (str (:body resp)))))))

(defn outbox [token] (:mails (j (call :get "/api/outbox" {:token token}))))
(defn mails-to [token email] (filter #(= email (:to %)) (outbox token)))
(defn find-token [re s] (second (re-find re (or s ""))))

;; ---------------------------------------------------------------- health and CORS
(let [r (call :get "/api/health")]
  (check "health answers ok, a version and the mail provider" (and (ok-json? r) (:version (j r)) (get-in (j r) [:mail :provider])) (short r)))

(let [r (call :options "/api/content" {:headers {"access-control-request-method" "PUT"
                                                  "access-control-request-headers" "authorization, content-type"}})]
  (check "CORS preflight answers 204 with the allowed methods and headers"
         (and (= 204 (:status r))
              (= site-origin (get-in r [:headers "access-control-allow-origin"]))
              (str/includes? (get-in r [:headers "access-control-allow-methods"] "") "PATCH")
              (str/includes? (str/lower-case (get-in r [:headers "access-control-allow-headers"] "")) "authorization"))
         (str (:status r) " " (:headers r))))

(let [r (call :get "/api/content")]
  (check "CORS header is on an ordinary answer" (= site-origin (get-in r [:headers "access-control-allow-origin"])) (str (:headers r))))

(let [r (call :get "/api/no-such-address")]
  (check "an unknown address answers 404 with ok false and CORS" (and (= 404 (:status r)) (false? (:ok (j r))) (get-in r [:headers "access-control-allow-origin"])) (short r)))

;; ---------------------------------------------------------------- sign in
(let [r (call :post "/api/auth/login" {:body {:email admin-email :password "a gentle wrong key"}})]
  (check "sign in with a wrong password answers 401" (= 401 (:status r)) (short r)))

(def admin-login (call :post "/api/auth/login" {:body {:email admin-email :password admin-password}}))
(def admin (:token (j admin-login)))
(check "the first Admin is created from ADMIN_EMAIL and ADMIN_PASSWORD and signs in"
       (and (ok-json? admin-login) (re-matches #"[0-9a-f]{64}" (str admin)) (= "Admin" (get-in (j admin-login) [:user :role])))
       (short admin-login))

(let [r (call :get "/api/auth/me" {:token admin})]
  (check "auth/me answers the signed in Admin" (and (ok-json? r) (= admin-email (get-in (j r) [:user :email]))) (short r)))

(let [r (call :get "/api/auth/me")]
  (check "auth/me without a token answers 401" (= 401 (:status r)) (short r)))

;; ---------------------------------------------------------------- accounts and roles
;; Tidy Admin accounts left by earlier runs of this script, so the last Admin check is exact.
(doseq [u (:users (j (call :get "/api/users" {:token admin})))
        :when (and (= "Admin" (:role u)) (str/starts-with? (:email u) "sunrise-admin-"))]
  (call :delete (str "/api/users/" (:id u)) {:token admin}))

(def editor-email (str "golden-mountain-" run-id "@example.org"))
(def editor-password "golden-mountain-1111")
(let [r (call :post "/api/users" {:token admin :body {:email editor-email :name "Golden Mountain Retreat" :role "Editor" :password editor-password}})]
  (check "an Admin creates an Editor account" (and (ok-json? r) (= "Editor" (get-in (j r) [:user :role]))) (short r)))

(let [r (call :post "/api/users" {:token admin :body {:email editor-email :name "Golden Mountain Retreat" :role "Editor" :password editor-password}})]
  (check "a second account with the same email answers 409" (= 409 (:status r)) (short r)))

(def editor-login (call :post "/api/auth/login" {:body {:email editor-email :password editor-password}}))
(def editor (:token (j editor-login)))
(def editor-id (get-in (j editor-login) [:user :id]))
(check "the Editor signs in" (and (ok-json? editor-login) (= "Editor" (get-in (j editor-login) [:user :role]))) (short editor-login))

(let [r (call :get "/api/users" {:token admin})]
  (check "an Admin lists the accounts" (and (ok-json? r) (some #(= editor-email (:email %)) (:users (j r))) (every? :createdAt (:users (j r)))) (short r)))

(let [r (call :get "/api/users" {:token editor})]
  (check "an Editor listing accounts answers 403" (= 403 (:status r)) (short r)))

(let [r (call :get "/api/settings" {:token editor})]
  (check "an Editor reading mail settings answers 403" (= 403 (:status r)) (short r)))

(let [r (call :get "/api/outbox" {:token editor})]
  (check "an Editor reading the outbox answers 403" (= 403 (:status r)) (short r)))

(let [r (call :patch (str "/api/users/" editor-id) {:token admin :body {:name "Golden Mountain Retreat House"}})]
  (check "an Admin renames an account with PATCH" (and (ok-json? r) (= "Golden Mountain Retreat House" (get-in (j r) [:user :name]))) (short r)))

(let [r (call :post "/api/auth/password" {:token editor :body {:current editor-password :next "golden-mountain-2222"}})
      r2 (call :post "/api/auth/login" {:body {:email editor-email :password "golden-mountain-2222"}})]
  (check "an account changes its own password and signs in with the new one" (and (ok-json? r) (ok-json? r2)) (str (short r) " / " (short r2))))

(let [r (call :post "/api/auth/password" {:token editor :body {:current "a gentle wrong key" :next "golden-mountain-3333"}})]
  (check "a password change with the wrong current password answers 400" (= 400 (:status r)) (short r)))

(let [admin-id (get-in (j admin-login) [:user :id])
      r (call :delete (str "/api/users/" admin-id) {:token admin})
      r2 (call :patch (str "/api/users/" admin-id) {:token admin :body {:role "Editor"}})]
  (check "the last Admin cannot be removed" (= 400 (:status r)) (short r))
  (check "the last Admin keeps the Admin role" (= 400 (:status r2)) (short r2)))

(let [r (call :post "/api/users" {:token admin :body {:email (str "sunrise-admin-" run-id "@example.org") :name "Sunrise Teacher" :role "Admin" :password "sunrise-4444-light"}})
      id (get-in (j r) [:user :id])
      r2 (call :delete (str "/api/users/" id) {:token admin})]
  (check "a second Admin can be added and removed" (and (ok-json? r) (ok-json? r2)) (str (short r) " / " (short r2))))

;; ---------------------------------------------------------------- website content
(def payload-1 {:styles {:accent "#8a5a2b"} :sections [{:id "welcome" :title "Welcome to Yingrig Sangha"}]
                :articles [{:title "Golden Mountain Retreat"}] :events [{:title "Spring Gathering " :run run-id}]
                :users [{:email "hidden@example.org"}] :subscribers [{:email "hidden@example.org"}] :campaigns [1] :settings {:a 1}
                :mailingWebhookUrl "https://example.org/hook" :activityLog [1] :inquiries [1]})
(def payload-2 {:styles {:accent "#3a6b4f"} :sections [{:id "welcome" :title "Lotus Garden Welcome"}] :run run-id})

(let [r (call :put "/api/content" {:token editor :body {:payload payload-1}})]
  (check "an Editor saves the website content" (and (ok-json? r) (:updatedAt (j r))) (short r)))

(let [r (call :get "/api/content")
      p (:payload (j r))]
  (check "public content answers the saved payload" (and (ok-json? r) (= "Welcome to Yingrig Sangha" (get-in p [:sections 0 :title])) (:updatedAt (j r))) (short r))
  (check "users, subscribers, campaigns, settings, mailingWebhookUrl, activityLog and inquiries are stripped"
         (not-any? #(contains? p %) [:users :subscribers :campaigns :settings :mailingWebhookUrl :activityLog :inquiries]) (str (keys p))))

(def hist-1 (:versions (j (call :get "/api/content/history" {:token editor}))))
(def version-1 (:id (first hist-1)))

(let [r (call :put "/api/content" {:token admin :body {:payload payload-2}})
      h (call :get "/api/content/history" {:token editor})
      v (:versions (j h))]
  (check "a second save answers ok" (ok-json? r) (short r))
  (check "history lists both saves newest first with savedAt and savedBy"
         (and (ok-json? h) (= version-1 (:id (second v))) (> (:id (first v)) version-1) (= admin-email (:savedBy (first v))) (:savedAt (first v)))
         (short h)))

(let [r (call :put "/api/content" {:body {:payload payload-2}})]
  (check "saving content without signing in answers 401" (= 401 (:status r)) (short r)))

(let [r (call :post (str "/api/content/restore/" version-1) {:token editor})]
  (check "an Editor restoring a version answers 403" (= 403 (:status r)) (short r)))

(let [r (call :post (str "/api/content/restore/" version-1) {:token admin})
      g (call :get "/api/content")]
  (check "an Admin restores the first version" (and (ok-json? r) (= "Welcome to Yingrig Sangha" (get-in (j r) [:payload :sections 0 :title]))) (short r))
  (check "after the restore the public content is the first version again" (= "Welcome to Yingrig Sangha" (get-in (j g) [:payload :sections 0 :title])) (short g)))

(let [big (apply str (repeat 120000 "lotus-sun")) ; 1.08 million characters, stored across three rows
      r (call :put "/api/content" {:token admin :body {:payload {:media [{:dataUrl big}] :run run-id}}})
      g (call :get "/api/content")
      back (call :post (str "/api/content/restore/" version-1) {:token admin})]
  (check "a payload over a million characters is saved in parts and read back whole"
         (and (ok-json? r) (= big (get-in (j g) [:payload :media 0 :dataUrl])) (ok-json? back)) (short r)))

(let [r (call :get "/" {})]
  (check "the website itself is served by the same Worker" (and (= 200 (:status r)) (str/includes? (str/lower-case (str (:body r))) "<html")) (str (:status r))))

;; ---------------------------------------------------------------- mail settings
(let [r (call :put "/api/settings" {:token admin :body {:listName "Yingrig Sangha" :fromName "Yingrig Sangha" :fromEmail "hello@example.org"
                                                          :replyTo "lotus@example.org" :provider "log" :apiKey "lotus-key-1111"
                                                          :doubleOptIn true :welcomeEnabled true :welcomeSubject "Welcome *|FNAME|* to *|LIST:NAME|*"
                                                          :welcomeHtml "<p>Dear *|FNAME|*, thank you for joining *|LIST:NAME|*.</p>"
                                                          :footerAddress "Golden Mountain Retreat, Lotus Lane 11, Somerset"}})
      g (call :get "/api/settings" {:token admin})
      s (:settings (j g))]
  (check "an Admin saves mail settings" (ok-json? r) (short r))
  (check "settings show the API key only as configured true" (and (ok-json? g) (true? (:configured s)) (not (contains? s :apiKey)) (= "log" (:provider s))) (short g)))

(let [r (call :put "/api/settings" {:token admin :body {:provider "carrier-pigeon"}})]
  (check "an unknown mail provider answers 400" (= 400 (:status r)) (short r)))

(let [r (call :get "/api/health")]
  (check "health shows the log provider as configured" (true? (get-in (j r) [:mail :configured])) (short r)))

;; ---------------------------------------------------------------- subscribe, double opt-in, confirm, welcome
(def sub-email (str "lotus-" run-id "@example.org"))
(let [r (call :post "/api/subscribe" {:body {:name "Lotus Bloom" :email sub-email :interests ["retreats"] :consent true}})]
  (check "public subscribe with double opt-in answers pending" (and (ok-json? r) (= "pending" (:status (j r)))) (short r)))

(def confirm-mail (first (filter #(= "confirm" (:kind %)) (mails-to admin sub-email))))
(def confirm-token (find-token #"/api/confirm\?t=([0-9a-f]+)" (:html confirm-mail)))
(check "a confirmation mail with the confirm address is written to the outbox" (and confirm-mail confirm-token (str/includes? (:html confirm-mail) "Lotus")) (str confirm-mail))

(let [r (call :get (str "/api/confirm?t=" confirm-token))]
  (check "the confirm address answers an HTML page" (and (= 200 (:status r)) (str/includes? (get-in r [:headers "content-type"]) "text/html")) (short r)))

(def sub-row (first (:subscribers (j (call :get (str "/api/subscribers?q=" sub-email) {:token editor})))))
(check "after confirming the subscriber is subscribed" (= "subscribed" (:status sub-row)) (str sub-row))
(check "the subscriber object carries every field of API.md"
       (every? #(contains? sub-row %) [:id :email :name :firstName :tags :interests :status :source :consent :createdAt :updatedAt :unsubscribedAt])
       (str (keys sub-row)))

(def welcome-mail (first (filter #(= "welcome" (:kind %)) (mails-to admin sub-email))))
(check "the welcome mail is sent with merge tags filled"
       (and welcome-mail (= "Welcome Lotus to Yingrig Sangha" (:subject welcome-mail)) (str/includes? (:html welcome-mail) "Dear Lotus,")
            (not (str/includes? (:html welcome-mail) "*|")))
       (str (:subject welcome-mail)))
(check "the welcome mail carries the unsubscribe footer, footer address and List-Unsubscribe header"
       (and (str/includes? (str (:html welcome-mail)) "/api/unsubscribe?t=") (str/includes? (str (:html welcome-mail)) "Golden Mountain Retreat, Lotus Lane 11")
            (str/includes? (str (get-in welcome-mail [:headers :List-Unsubscribe])) "/api/unsubscribe?t="))
       (str (:headers welcome-mail)))

(let [r (call :post "/api/subscribe" {:body {:name "Lotus Bloom Light" :email (str/upper-case sub-email) :interests ["teachings"] :consent true}})
      list (j (call :get (str "/api/subscribers?q=" sub-email) {:token editor}))
      s (first (:subscribers list))]
  (check "subscribing a known email again updates instead of duplicating"
         (and (ok-json? r) (= "subscribed" (:status (j r))) (= 1 (:total list)) (= "Lotus Bloom Light" (:name s)) (= #{"retreats" "teachings"} (set (:interests s))))
         (str (short r) " " list)))

(let [r (call :get "/api/confirm?t=00ff00ff")]
  (check "an unknown confirm token answers 404" (= 404 (:status r)) (short r)))

;; ---------------------------------------------------------------- unsubscribe
(def unsub-token (find-token #"/api/unsubscribe\?t=([0-9a-f]+)" (:html welcome-mail)))
(let [r (call :get (str "/api/unsubscribe?t=" unsub-token))]
  (check "the unsubscribe page answers HTML with a button" (and (= 200 (:status r)) (str/includes? (:body r) "<button") (str/includes? (:body r) "method=\"post\"")) (short r)))
(let [r (call :post (str "/api/unsubscribe?t=" unsub-token))
      s (first (:subscribers (j (call :get (str "/api/subscribers?q=" sub-email) {:token editor}))))]
  (check "posting to the unsubscribe address sets status unsubscribed" (and (= 200 (:status r)) (= "unsubscribed" (:status s)) (:unsubscribedAt s)) (str (:status s))))

;; ---------------------------------------------------------------- rate limit
(def rate-email (str "sunflower-" run-id "@example.org"))
(let [codes (vec (for [_ (range 11)] (:status (call :post "/api/subscribe" {:body {:name "Sunflower" :email rate-email :consent true}}))))]
  (check "subscribe allows 10 per email address per hour and answers 429 on the 11th" (and (every? #{200} (take 10 codes)) (= 429 (last codes))) (str codes)))

;; ---------------------------------------------------------------- subscribers, import, export, tags
(def tag (str "retreat-" run-id))
(def gather-tag (str "gathering-" run-id))
(def csv (str "email,name,tags\n"
              "maple-" run-id "@example.org,Maple Light,teachers;" tag "\n"
              "\"river-" run-id "@example.org\",\"River Song, Kind\"," tag "\n"
              "not-an-address,Gentle Breeze,\n"))
(let [r (call :post "/api/subscribers/import" {:token editor :body {:csv csv :tags [gather-tag]}})]
  (check "csv import adds two and skips the line without an address" (and (ok-json? r) (= 2 (:added (j r))) (= 0 (:updated (j r))) (= 1 (:skipped (j r)))) (short r)))
(let [r (call :post "/api/subscribers/import" {:token editor :body {:csv csv}})]
  (check "importing the same csv again updates the two" (and (ok-json? r) (= 0 (:added (j r))) (= 2 (:updated (j r)))) (short r)))

(let [r (call :get (str "/api/subscribers?tag=" tag "&status=subscribed&page=1&size=10") {:token editor})
      s (:subscribers (j r))]
  (check "subscribers filter by tag and status with a total" (and (ok-json? r) (= 2 (:total (j r))) (every? #(some #{tag} (:tags %)) s)
                                                                 (some #(= "River Song, Kind" (:name %)) s) (some #(some #{gather-tag} (:tags %)) s))
         (short r)))

(let [r (call :get (str "/api/subscribers?q=" run-id "&page=1&size=1") {:token editor})]
  (check "subscribers page through results with size" (and (ok-json? r) (= 1 (count (:subscribers (j r)))) (>= (:total (j r)) 4)) (short r)))

(let [r (call :get "/api/subscribers/export" {:token editor})]
  (check "export answers a csv with the imported people"
         (and (= 200 (:status r)) (str/includes? (get-in r [:headers "content-type"]) "text/csv") (str/includes? (:body r) (str "maple-" run-id "@example.org"))
              (str/starts-with? (:body r) "email,name"))
         (str (:status r))))

(let [r (call :get "/api/subscribers/export")]
  (check "export without signing in answers 401" (= 401 (:status r)) (short r)))

(let [r (call :get "/api/tags" {:token editor})
      t (first (filter #(= tag (:tag %)) (:tags (j r))))]
  (check "tags answer each tag with its count" (and (ok-json? r) (= 2 (:count t))) (short r)))

(def added (call :post "/api/subscribers" {:token editor :body {:email (str "jasmine-" run-id "@example.org") :name "Jasmine Dawn" :tags ["volunteers"] :interests ["kitchen"] :status "subscribed"}}))
(def added-id (get-in (j added) [:subscriber :id]))
(check "an Editor adds a subscriber" (and (ok-json? added) (= "Jasmine" (get-in (j added) [:subscriber :firstName]))) (short added))
(let [r (call :patch (str "/api/subscribers/" added-id) {:token editor :body {:tags ["volunteers" "garden"] :status "cleaned"}})]
  (check "an Editor updates a subscriber with PATCH" (and (ok-json? r) (= "cleaned" (get-in (j r) [:subscriber :status])) (= ["volunteers" "garden"] (get-in (j r) [:subscriber :tags]))) (short r)))
(let [r (call :patch (str "/api/subscribers/" added-id) {:token editor :body {:status "sparkly"}})]
  (check "an unknown subscriber status answers 400" (= 400 (:status r)) (short r)))
(let [r (call :delete (str "/api/subscribers/" added-id) {:token editor})
      r2 (call :delete (str "/api/subscribers/" added-id) {:token editor})]
  (check "an Editor deletes a subscriber, and deleting again answers 404" (and (ok-json? r) (= 404 (:status r2))) (str (short r) " / " (short r2))))
(let [r (call :get "/api/subscribers")]
  (check "listing subscribers without signing in answers 401" (= 401 (:status r)) (short r)))

;; ---------------------------------------------------------------- inquiries
(def inquiry-email (str "willow-" run-id "@example.org"))
(let [r (call :post "/api/inquiry" {:body {:name "Willow Grace" :email inquiry-email :note "May I bring my daughter?" :eventTitle "Golden Mountain Retreat"}})
      s (first (:subscribers (j (call :get (str "/api/subscribers?q=" inquiry-email) {:token editor}))))]
  (check "a public event inquiry answers ok" (ok-json? r) (short r))
  (check "a new person from an inquiry becomes a contact tagged with the event"
         (and (= "contact" (:status s)) (some #{"Inquiry: Golden Mountain Retreat"} (:tags s))) (str s)))
(let [r (call :post "/api/inquiry" {:body {:name "Maple Light" :email (str "maple-" run-id "@example.org") :note "Is there parking?" :eventTitle "Spring Gathering"}})
      s (first (:subscribers (j (call :get (str "/api/subscribers?q=maple-" run-id) {:token editor}))))]
  (check "an inquiry from a known subscriber keeps the status and adds the tag"
         (and (ok-json? r) (= "subscribed" (:status s)) (some #{"Inquiry: Spring Gathering"} (:tags s)) (some #{tag} (:tags s))) (str s)))
(def inquiries (:inquiries (j (call :get "/api/inquiries" {:token editor}))))
(def willow-inquiry (first (filter #(= inquiry-email (:email %)) inquiries)))
(check "an Editor lists inquiries with every field"
       (and willow-inquiry (= "Golden Mountain Retreat" (:eventTitle willow-inquiry)) (= "May I bring my daughter?" (:note willow-inquiry)) (:createdAt willow-inquiry))
       (str (first inquiries)))
(let [r (call :get "/api/inquiries")]
  (check "listing inquiries without signing in answers 401" (= 401 (:status r)) (short r)))
(let [r (call :delete (str "/api/inquiries/" (:id willow-inquiry)) {:token editor})
      left (:inquiries (j (call :get "/api/inquiries" {:token editor})))]
  (check "an Editor deletes an inquiry" (and (ok-json? r) (not-any? #(= (:id willow-inquiry) (:id %)) left)) (short r)))

;; ---------------------------------------------------------------- campaigns
(def campaign-html (str "<html><body><h1>Dear *|FNAME|*</h1><p>The *|LIST:NAME|* spring news for *|EMAIL|*, *|CURRENT_YEAR|*.</p>"
                        "<p><a href=\"https://example.org/golden-mountain?run=" run-id "\">Golden Mountain Retreat</a></p></body></html>"))
(def created (call :post "/api/campaigns" {:token editor :body {:name (str "Spring news " run-id) :subject "Spring blessings, *|FNAME|*"
                                                                 :previewText "Retreat dates inside" :html campaign-html
                                                                 :segment {:tags [tag] :match "any" :status "subscribed"}}}))
(def campaign (get-in (j created) [:campaign]))
(def cid (:id campaign))
(check "an Editor creates a draft campaign with every field of API.md"
       (and (ok-json? created) (= "draft" (:status campaign))
            (every? #(contains? campaign %) [:id :name :subject :previewText :fromName :replyTo :html :segment :status :scheduledAt :sentAt :createdAt :updatedAt :stats]))
       (short created))

(let [r (call :get "/api/campaigns" {:token editor})]
  (check "campaigns list includes the new campaign" (and (ok-json? r) (some #(= cid (:id %)) (:campaigns (j r)))) (short r)))
(let [r (call :patch (str "/api/campaigns/" cid) {:token editor :body {:fromName "Yingrig Sangha Retreats"}})]
  (check "a draft campaign is edited with PATCH" (and (ok-json? r) (= "Yingrig Sangha Retreats" (get-in (j r) [:campaign :fromName]))) (short r)))
(let [r (call :get (str "/api/campaigns/" cid) {:token editor})]
  (check "a campaign is read by its id" (and (ok-json? r) (= cid (get-in (j r) [:campaign :id]))) (short r)))
(let [r (call :get (str "/api/campaigns/" cid "/recipients") {:token editor})]
  (check "recipients count the subscribed people of the tag segment" (and (ok-json? r) (= 2 (:count (j r)))) (short r)))
(let [r (call :patch (str "/api/campaigns/" cid) {:token editor :body {:segment {:tags [tag "teachers"] :match "all"}}})
      c (call :get (str "/api/campaigns/" cid "/recipients") {:token editor})
      _ (call :patch (str "/api/campaigns/" cid) {:token editor :body {:segment {:tags [tag] :match "any"}}})]
  (check "a segment matching all tags narrows the recipients" (and (ok-json? r) (= 1 (:count (j c)))) (short c)))

(def dup (call :post (str "/api/campaigns/" cid "/duplicate") {:token editor}))
(def dup-id (get-in (j dup) [:campaign :id]))
(check "a campaign is duplicated as a new draft" (and (ok-json? dup) (not= cid dup-id) (= "draft" (get-in (j dup) [:campaign :status])) (str/includes? (get-in (j dup) [:campaign :name]) "(copy)")) (short dup))

(let [r (call :post (str "/api/campaigns/" cid "/test") {:token editor :body {:to "lotus@example.org"}})
      m (first (filter #(= "test" (:kind %)) (mails-to admin "lotus@example.org")))]
  (check "a test mail is sent" (ok-json? r) (short r))
  (check "the test mail is in the outbox with a [Test] subject" (and m (str/starts-with? (:subject m) "[Test] Spring blessings")) (str (:subject m))))

(let [r (call :post (str "/api/campaigns/" cid "/send") {:token editor})]
  (check "sending to the tag segment queues two recipients" (and (ok-json? r) (= 2 (:queued (j r)))) (short r)))

(def maple-mail (first (filter #(= "campaign" (:kind %)) (mails-to admin (str "maple-" run-id "@example.org")))))
(def river-mail (first (filter #(= "campaign" (:kind %)) (mails-to admin (str "river-" run-id "@example.org")))))
(check "each recipient of the segment receives the campaign" (and maple-mail river-mail) (str (count (outbox admin))))
(check "merge tags are filled in the subject and html in the outbox"
       (and (= "Spring blessings, Maple" (:subject maple-mail)) (str/includes? (:html maple-mail) "Dear Maple")
            (str/includes? (:html maple-mail) (str "maple-" run-id "@example.org")) (str/includes? (:html maple-mail) "Yingrig Sangha spring news")
            (str/includes? (:html maple-mail) (str (.getYear (java.time.LocalDate/now)))) (str/includes? (:html river-mail) "Dear River")
            (not (str/includes? (:html maple-mail) "*|")))
       (str (:subject maple-mail)))
(check "the campaign mail has the open pixel, tracked links, footer and List-Unsubscribe header"
       (and (re-find #"/api/t/o/[0-9a-f]+\.gif" (:html maple-mail)) (re-find #"/api/t/c/[0-9a-f]+\?u=https%3A%2F%2Fexample\.org%2Fgolden-mountain" (:html maple-mail))
            (str/includes? (:html maple-mail) "Unsubscribe") (str/includes? (str (get-in maple-mail [:headers :List-Unsubscribe])) "/api/unsubscribe?t=")
            (str/includes? (:html maple-mail) "Retreat dates inside") (= "Yingrig Sangha Retreats" (:fromName maple-mail)))
       (str (:headers maple-mail)))
(check "people outside the segment receive nothing" (empty? (filter #(= "campaign" (:kind %)) (mails-to admin sub-email))) "")

(let [r (call :get (str "/api/campaigns/" cid) {:token editor})]
  (check "the campaign is marked sent with sentAt" (and (= "sent" (get-in (j r) [:campaign :status])) (get-in (j r) [:campaign :sentAt])) (short r)))
(let [r (call :patch (str "/api/campaigns/" cid) {:token editor :body {:subject "Changed later"}})]
  (check "a sent campaign cannot be edited" (= 409 (:status r)) (short r)))
(let [r (call :post (str "/api/campaigns/" cid "/send") {:token editor})]
  (check "a sent campaign cannot be sent twice" (= 409 (:status r)) (short r)))

(def send-id (find-token #"/api/t/o/([0-9a-f]+)\.gif" (:html maple-mail)))
(def click-path (str/replace (find-token #"href=\"[^\"]*?(/api/t/c/[^\"]+)\"" (:html maple-mail)) "&amp;" "&"))
(let [r (call :get (str "/api/t/o/" send-id ".gif"))
      _ (call :get (str "/api/t/o/" send-id ".gif"))]
  (check "the open pixel answers a gif" (and (= 200 (:status r)) (= "image/gif" (get-in r [:headers "content-type"]))) (str (:status r))))
(let [r (call :get click-path)]
  (check "the click address redirects to the original link"
         (and (= 302 (:status r)) (= (str "https://example.org/golden-mountain?run=" run-id) (get-in r [:headers "location"]))) (str (:status r) " " (:headers r))))
(let [r (call :get "/api/t/c/00ff00ff?u=https%3A%2F%2Fexample.org")]
  (check "a click address with an unknown send answers 404 and does not redirect" (= 404 (:status r)) (short r)))
(let [maple-unsub (str/replace (find-token #"href=\"[^\"]*?(/api/unsubscribe\?t=[^\"]+)\"" (:html maple-mail)) "&amp;" "&")]
  (call :post maple-unsub))
(let [r (call :get (str "/api/campaigns/" cid "/report") {:token editor})
      rep (j r)]
  (check "the report counts recipients, sent and failed" (and (ok-json? r) (= 2 (:recipients rep)) (= 2 (:sent rep)) (= 0 (:failed rep))) (short r))
  (check "the report counts the opens and the unique open" (and (= 2 (:opens rep)) (= 1 (:uniqueOpens rep))) (short r))
  (check "the report counts the click and its link" (and (= 1 (:clicks rep)) (= 1 (:uniqueClicks rep))
                                                         (= [{:url (str "https://example.org/golden-mountain?run=" run-id) :clicks 1}] (mapv #(select-keys % [:url :clicks]) (:links rep))))
         (short r))
  (check "the report counts the unsubscribe from the campaign mail" (= 1 (:unsubscribes rep)) (short r)))

;; ---------------------------------------------------------------- scheduled sending through the cron handler
(let [r (call :patch (str "/api/campaigns/" dup-id) {:token editor :body {:segment {:tags [gather-tag] :match "any"} :subject "Gathering news for *|NAME|*"}})]
  (check "the duplicate is pointed at another tag" (ok-json? r) (short r)))
(let [r (call :post (str "/api/campaigns/" dup-id "/schedule") {:token editor :body {:at "2099-01-01T07:00:00Z"}})
      u (call :post (str "/api/campaigns/" dup-id "/unschedule") {:token editor})]
  (check "a campaign is scheduled for later" (and (ok-json? r) (= "scheduled" (get-in (j r) [:campaign :status])) (= "2099-01-01T07:00:00.000Z" (get-in (j r) [:campaign :scheduledAt]))) (short r))
  (check "a scheduled campaign is unscheduled back to draft" (and (ok-json? u) (= "draft" (get-in (j u) [:campaign :status]))) (short u)))
(let [far (call :post (str "/api/campaigns/" dup-id "/schedule") {:token editor :body {:at "2099-01-01T07:00:00Z"}})
      cron1 (call :get "/__scheduled?cron=*%2F5+*+*+*+*")
      still (get-in (j (call :get (str "/api/campaigns/" dup-id) {:token editor})) [:campaign :status])]
  (check "the cron leaves a campaign that is not yet due" (and (ok-json? far) (= 200 (:status cron1)) (= "scheduled" still)) (str (:status cron1) " " still)))
(let [due (.toString (.minusSeconds (java.time.Instant/now) 60))
      r (call :post (str "/api/campaigns/" dup-id "/schedule") {:token editor :body {:at due}})
      cron (call :get "/__scheduled?cron=*%2F5+*+*+*+*")
      c (get-in (j (call :get (str "/api/campaigns/" dup-id) {:token editor})) [:campaign])
      rep (j (call :get (str "/api/campaigns/" dup-id "/report") {:token editor}))
      m (first (filter #(= "campaign" (:kind %)) (mails-to admin (str "river-" run-id "@example.org"))))
      gathering-mails (filter #(and (= "campaign" (:kind %)) (str/starts-with? (:subject %) "Gathering news")) (outbox admin))]
  (check "the cron handler sends a scheduled campaign that is due (River, since Maple unsubscribed)"
         (and (ok-json? r) (= 200 (:status cron)) (= "sent" (:status c)) (= 1 (:recipients rep)) (= 1 (:sent rep))) (str (:status cron) " " (:status c) " " rep))
  (check "the scheduled mails have NAME filled" (some #(= "Gathering news for River Song, Kind" (:subject %)) gathering-mails) (str (map :subject gathering-mails))))

(let [r (call :delete (str "/api/campaigns/" dup-id) {:token editor})
      g (call :get (str "/api/campaigns/" dup-id) {:token editor})]
  (check "a campaign is deleted" (and (ok-json? r) (= 404 (:status g))) (short r)))

(let [r (call :get "/api/campaigns")]
  (check "campaigns without signing in answer 401" (= 401 (:status r)) (short r)))

;; ---------------------------------------------------------------- the log provider and sign out
(let [r (call :get "/api/outbox" {:token admin})
      m (first (:mails (j r)))]
  (check "the outbox answers the newest log provider mails with their fields"
         (and (ok-json? r) (<= (count (:mails (j r))) 100) (every? #(contains? m %) [:to :subject :html :text :headers :createdAt])) (short r)))

(let [r (call :delete (str "/api/users/" editor-id) {:token admin})
      me (call :get "/api/auth/me" {:token editor})]
  (check "removing an account also ends its sessions" (and (ok-json? r) (= 401 (:status me))) (short me)))

(let [r (call :post "/api/auth/logout" {:token admin})
      me (call :get "/api/auth/me" {:token admin})]
  (check "sign out ends the session" (and (ok-json? r) (= 401 (:status me))) (short me)))

;; ---------------------------------------------------------------- total
(let [n (count @results) p (count (filter true? @results))]
  (out! (str "TOTAL " p " of " n " checks pass" (when (< p n) (str ", " (- n p) " FAIL"))))
  (let [f (fs/file (fs/parent *file*) "last_run.txt")]
    (spit f (str "Yingrig Sangha server checks against " base " on " (java.time.Instant/now) "\n" (str/join "\n" @lines) "\n") :encoding "UTF-8"))
  (System/exit (if (= p n) 0 1)))
