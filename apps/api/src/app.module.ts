import { Module } from "@nestjs/common";
import { GalleriesController, MeController } from "./account/account.controller.js";
import { AccountService } from "./account/account.service.js";
import { ApprovalsController } from "./approvals/approvals.controller.js";
import { ApprovalsService } from "./approvals/approvals.service.js";
import { AuthGuard, UserGuard, VisitorGuard } from "./auth/auth.guard.js";
import { AgreementReminderJob } from "./consignments/agreement-reminder.job.js";
import { ChallansController } from "./consignments/challans.controller.js";
import { ChallansService } from "./consignments/challans.service.js";
import { SavedViewsController, SavedViewsService } from "./inventory/views.controller.js";
import { MovementsController } from "./inventory/movements.controller.js";
import { MovementsService } from "./inventory/movements.service.js";
import { ConsignmentsController, SigningController } from "./consignments/consignments.controller.js";
import { ConsignmentsService } from "./consignments/consignments.service.js";
import { ContactsController } from "./crm/contacts.controller.js";
import { ContactsService } from "./crm/contacts.service.js";
import { EnquiriesController } from "./crm/enquiries.controller.js";
import { EnquiriesService } from "./crm/enquiries.service.js";
import { Db } from "./db/db.service.js";
import { DiscoveryController } from "./discovery/discovery.controller.js";
import { DiscoveryService } from "./discovery/discovery.service.js";
import { QualityJob } from "./discovery/quality.job.js";
import { ExhibitionsController, PublicShowsController } from "./exhibitions/exhibitions.controller.js";
import { ExhibitionsService } from "./exhibitions/exhibitions.service.js";
import { PublicShowsService } from "./exhibitions/public-shows.service.js";
import { ExportsController } from "./exports/exports.controller.js";
import { ExportsService } from "./exports/exports.service.js";
import { HealthController } from "./health/health.controller.js";
import { ArtistsService } from "./inventory/artists.service.js";
import { ArtworksService } from "./inventory/artworks.service.js";
import { ImportsController } from "./imports/imports.controller.js";
import { ImportsService } from "./imports/imports.service.js";
import { EditionsController } from "./inventory/editions.controller.js";
import { EditionsService } from "./inventory/editions.service.js";
import { ArtistsController, ArtworksController, PublicArtworksController } from "./inventory/inventory.controller.js";
import { NfcTagsController } from "./linkhub/nfc-tags.controller.js";
import { NfcTagsService } from "./linkhub/nfc-tags.service.js";
import { ShortLinksController, StoryController } from "./linkhub/short-links.controller.js";
import { ShortLinksService } from "./linkhub/short-links.service.js";
import { MembersController, MyInvitationsController } from "./members/members.controller.js";
import { MembersService } from "./members/members.service.js";
import { EmailService } from "./notifications/email.service.js";
import { FilesController } from "./files/files.controller.js";
import { FilesService } from "./files/files.service.js";
import { SitemapController, SitemapService } from "./discovery/sitemap.controller.js";
import { HoldExpiryJob } from "./sales/hold-expiry.job.js";
import { HoldsController } from "./sales/holds.controller.js";
import { HoldsService } from "./sales/holds.service.js";
import { OffersController } from "./sales/offers.controller.js";
import { OffersService } from "./sales/offers.service.js";
import { InvoiceMailService } from "./sales/invoice-mail.service.js";
import { InvoicesController, SharedInvoicesController } from "./sales/invoices.controller.js";
import { InvoicesService } from "./sales/invoices.service.js";
import { PaymentsController } from "./sales/payments.controller.js";
import { PaymentsService } from "./sales/payments.service.js";
import { PayoutsController } from "./payouts/payouts.controller.js";
import { PayoutsService } from "./payouts/payouts.service.js";
import { TaxReportsController } from "./finance/tax-reports.controller.js";
import { TaxReportsService } from "./finance/tax-reports.service.js";
import { ConnectionsService } from "./integrations/connections.service.js";
import { IntegrationsController, PaymentLinksController, RazorpayWebhookController } from "./integrations/integrations.controller.js";
import { PaymentLinksService } from "./integrations/payment-links.service.js";
import { ReconcileJob } from "./integrations/reconcile.job.js";
import { ClaimsAdminController } from "./platform/claims.controller.js";
import { ClaimsAdminService } from "./platform/claims.service.js";
import { PlatformController } from "./platform/platform.controller.js";
import { PlatformService } from "./platform/platform.service.js";
import { TidyJob } from "./platform/tidy.job.js";
import { GrievancesAdminController, GrievancesController } from "./moderation/grievances.controller.js";
import { GrievancesService } from "./moderation/grievances.service.js";
import { ModerationController, ReportsDeskController } from "./moderation/moderation.controller.js";
import { ModerationJob } from "./moderation/moderation.job.js";
import { ModerationService } from "./moderation/moderation.service.js";
import { ReportsDeskService } from "./moderation/reports.service.js";
import { PublicBoardsController, SavesController } from "./collector/saves.controller.js";
import { SavesService } from "./collector/saves.service.js";
import { MyThreadsController, ThreadsController } from "./crm/threads.controller.js";
import { PrivacyController, SignUpController, UnsubscribeController } from "./privacy/privacy.controller.js";
import { PrivacyJob } from "./privacy/privacy.job.js";
import { PrivacyService } from "./privacy/privacy.service.js";
import { ThreadsJob } from "./crm/threads.job.js";
import { ThreadsService } from "./crm/threads.service.js";
import { CommentsController } from "./posts/comments.controller.js";
import { CommentsService } from "./posts/comments.service.js";
import { FeedJob } from "./posts/feed.job.js";
import { FeedService } from "./posts/feed.service.js";
import { FollowsController, PostsController, PublicFeedController } from "./posts/posts.controller.js";
import { PostsService } from "./posts/posts.service.js";
import { ClaimsController, ProfileController, PublicArtistsController, PublicGalleriesController, VerificationController } from "./presence/presence.controller.js";
import { ClaimService } from "./presence/claim.service.js";
import { ProfileService } from "./presence/profile.service.js";
import { VerificationService } from "./presence/verification.service.js";
import { PublicService } from "./presence/public.service.js";
import { HomeAdminController } from "./platform/home.controller.js";
import { HomeService } from "./platform/home.service.js";
import { SupportAdminController, SupportController } from "./support/support.controller.js";
import { SupportService } from "./support/support.service.js";
import { LinksController, PlayedController } from "./linkhub/links.controller.js";
import { LinksService } from "./linkhub/links.service.js";
import { SystemController } from "./system/system.controller.js";
import { SystemService } from "./system/system.service.js";
import { LabelsService } from "./publications/labels.service.js";
import { LabelsController, PublicationsController, SharedDocumentsController } from "./publications/publications.controller.js";
import { PublicationsService } from "./publications/publications.service.js";
import { DashboardController, ReportsController } from "./reports/reports.controller.js";
import { DashboardService } from "./reports/dashboard.service.js";
import { ReportsService } from "./reports/reports.service.js";
import { SecurityController } from "./security/security.controller.js";
import { SecurityService } from "./security/security.service.js";
import { SettingsController } from "./settings/settings.controller.js";
import { SettingsService } from "./settings/settings.service.js";
import { TaxSettingsController } from "./settings/tax-settings.controller.js";
import { TaxSettingsService } from "./settings/tax-settings.service.js";

@Module({
  controllers: [
    HealthController,
    ShortLinksController,
    StoryController,
    NfcTagsController,
    MeController,
    GalleriesController,
    SettingsController,
    MembersController,
    MyInvitationsController,
    ArtistsController,
    ArtworksController,
    PublicArtworksController,
    EnquiriesController,
    ContactsController,
    HoldsController,
    OffersController,
    FilesController,
    SitemapController,
    TaxSettingsController,
    InvoicesController,
    SharedInvoicesController,
    PaymentsController,
    ApprovalsController,
    EditionsController,
    ImportsController,
    SecurityController,
    ExportsController,
    ChallansController,
    ConsignmentsController,
    MovementsController,
    SavedViewsController,
    SigningController,
    PublicationsController,
    LabelsController,
    HomeAdminController, SupportAdminController, SupportController, SystemController, LinksController, PlayedController,
    SharedDocumentsController,
    PayoutsController,
    TaxReportsController,
    ReportsController,
    DashboardController,
    IntegrationsController,
    PaymentLinksController,
    RazorpayWebhookController,
    ProfileController,
    VerificationController,
    ClaimsController,
    ExhibitionsController,
    PublicShowsController,
    PostsController,
    PublicFeedController,
    FollowsController,
    SavesController,
    MyThreadsController,
    ThreadsController,
    PublicBoardsController,
    CommentsController,
    ReportsDeskController,
    ModerationController,
    GrievancesController,
    GrievancesAdminController,
    ClaimsAdminController,
    PlatformController,
    PublicGalleriesController,
    PublicArtistsController,
    DiscoveryController,
    SignUpController,
    PrivacyController,
    UnsubscribeController,
  ],
  providers: [Db, InvoiceMailService, PlatformService, ClaimService, ExhibitionsService, PublicShowsService, PostsService, FeedService, SavesService, ThreadsService, ThreadsJob, LinksService, PrivacyService, PrivacyJob,
    SavesService, FeedJob, CommentsService, ReportsDeskService, ModerationService, GrievancesService, ModerationJob, ClaimsAdminService, TidyJob, VerificationService, ProfileService, PublicService, DiscoveryService, QualityJob, AuthGuard, UserGuard, VisitorGuard, AccountService, ShortLinksService, NfcTagsService, SettingsService, MembersService, ArtistsService, ArtworksService, EnquiriesService, EmailService, ContactsService, HoldsService, OffersService, FilesService, SitemapService, HoldExpiryJob, TaxSettingsService, InvoicesService, PaymentsService, ApprovalsService, EditionsService, ImportsService, SecurityService, ExportsService, ConsignmentsService, AgreementReminderJob, ChallansService, MovementsService, SavedViewsService, PayoutsService, TaxReportsService, ReportsService, DashboardService, ConnectionsService, PaymentLinksService, ReconcileJob, PublicationsService, LabelsService, HomeService, SupportService, SystemService],
})
export class AppModule {}
